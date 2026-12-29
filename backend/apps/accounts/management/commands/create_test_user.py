import json

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from rest_framework_simplejwt.tokens import RefreshToken


class Command(BaseCommand):
    help = (
        "Create (or reset) a user for the executable specs in acceptance/ and print "
        '{"id", "access", "refresh"} as JSON (the specs put "refresh" in '
        "the browser's cookie jar). DEBUG only."
    )

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument("password")
        parser.add_argument("--superuser", action="store_true", help="Make them a superuser")

    def handle(self, *args, username, password, superuser, **options):
        if not settings.DEBUG:
            raise CommandError("create_test_user only runs with DEBUG=true")
        user, _ = get_user_model().objects.get_or_create(username=username)
        user.set_password(password)
        user.is_staff = user.is_superuser = superuser
        user.save()
        # A token pair minted here, not through POST /api/auth/token/: scenarios that only need
        # to *be* signed in then skip the captcha's few seconds and the per-IP sign-in limit
        # (spec 0015). Scenarios about signing in still go through the real form.
        refresh = RefreshToken.for_user(user)
        tokens = {"access": str(refresh.access_token), "refresh": str(refresh)}
        self.stdout.write(json.dumps({"id": user.id, **tokens}))
