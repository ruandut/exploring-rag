"""Sign-in routes under /api/auth/ (spec 0001; captcha and 2FA from spec 0015; the refresh
token's cookie and sign-out from spec 0017).

The captcha, the token views and the 2FA routes are django-foundation's: the same code
rent-tracker and Eden Tracker run. RAG Lab only decides where they're mounted.
"""

from django.urls import include, path
from foundation.security.views import LoginView, LogoutView, RefreshView

from . import views

urlpatterns = [
    # GET captcha/ — a fresh ALTCHA challenge (public, rate limited).
    path("", include("foundation.security.urls")),
    # SimpleJWT behind the captcha and the per-IP "auth" limit. Someone with 2FA gets
    # {mfa_required, mfa_token, methods} instead of tokens and finishes at mfa/login/. Tokens
    # arrive as {access} plus the refresh token's cookie, which only paths under token/ receive.
    path("token/", LoginView.as_view(), name="token_obtain_pair"),
    # Both read that cookie, so both want the X-Requested-With header and our own Origin (CSRF).
    path("token/refresh/", RefreshView.as_view(), name="token_refresh"),
    path("token/logout/", LogoutView.as_view(), name="token_logout"),
    path("me/", views.me, name="me"),
    # Two-factor sign-in: manage your own factors (signed in), and the public second step.
    path("mfa/", include("foundation.mfa.urls")),
]
