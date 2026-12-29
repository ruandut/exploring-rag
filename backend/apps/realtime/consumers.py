"""The single websocket endpoint the frontend keeps open: /ws/events/.

Protocol (client → server):
    {"type": "auth", "token": "<JWT access token>"}   must be the first message;
                                                      sent again, it renews the sign-in
    {"type": "ping"}
    anything else is dispatched to a handler a domain app registered (see handlers.py),
    e.g. {"type": "agent.ask", ...} / {"type": "agent.cancel", "run_id": ...}

A socket lasts as long as the last access token it was given: when that expires, it's closed with
4401 (spec 0017). The browser sends a fresh token shortly before, so a session that has ended, and
so can't get one, loses its socket within the token's 15 minutes.

Server → client events are typed in frontend/src/lib/socket.ts (the event contract).
"""

import asyncio
import logging
import time
from collections.abc import Coroutine

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import AccessToken

from .events import user_group
from .handlers import get_handler

log = logging.getLogger(__name__)

# Custom close codes (4000-4999 are reserved for applications).
CLOSE_UNAUTHENTICATED = 4401


@database_sync_to_async
def _user_from_token(raw: str):
    """The token's user and when it expires (seconds since 1970), or (None, 0)."""
    try:
        token = AccessToken(raw)
    except TokenError:
        return None, 0
    User = get_user_model()
    return User.objects.filter(pk=token["user_id"], is_active=True).first(), token["exp"]


class EventsConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.user = None
        self.group = None
        self._background: dict[str, asyncio.Task] = {}
        await self.accept()
        self.deadline = asyncio.create_task(self._close_after(settings.WS_AUTH_TIMEOUT))

    async def _close_after(self, seconds: float):
        """One deadline at a time: first to authenticate at all, then the token's expiry."""
        await asyncio.sleep(seconds)
        await self.close(code=CLOSE_UNAUTHENTICATED)

    async def disconnect(self, code):
        self.deadline.cancel()
        for task in self._background.values():
            task.cancel()
        if self.group:
            await self.channel_layer.group_discard(self.group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        kind = content.get("type")

        if kind == "auth":  # the first message, or a fresh token on an open socket
            await self._authenticate(content)
            return
        if self.user is None:
            await self.close(code=CLOSE_UNAUTHENTICATED)
            return

        if kind == "ping":
            await self.send_json({"type": "pong"})
            return

        handler = get_handler(kind)
        if handler is None:
            await self.send_json({"type": "error", "detail": f"Unknown message type: {kind}"})
            return
        await handler(self, content)

    async def _authenticate(self, content):
        user, expires_at = await _user_from_token(content.get("token", ""))
        # A socket never changes hands: its group and background work belong to its first user.
        if user is None or (self.user is not None and user.pk != self.user.pk):
            await self.send_json({"type": "auth.error", "detail": "Invalid or expired token"})
            await self.close(code=CLOSE_UNAUTHENTICATED)
            return
        self.user = user
        self.deadline.cancel()
        self.deadline = asyncio.create_task(self._close_after(expires_at - time.time()))
        self.group = user_group(user.id)
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.send_json(
            {"type": "auth.ok", "user": {"id": user.id, "username": user.username}}
        )

    # --- group messages (sent via apps.realtime.events) -------------------------------
    async def user_event(self, event):
        if key := event.get("cancel_background"):
            self.cancel_background(key)
        await self.send_json(event["payload"])

    # --- background work owned by this socket (used by registered handlers) ------------
    def start_background(self, key: str, coro: Coroutine) -> None:
        task = asyncio.create_task(coro)
        self._background[key] = task
        task.add_done_callback(lambda _: self._background.pop(key, None))

    def owns_background(self, key: str) -> bool:
        return key in self._background

    def cancel_background(self, key: str) -> bool:
        task = self._background.pop(key, None)
        if task is None:
            return False
        task.cancel()
        return True
