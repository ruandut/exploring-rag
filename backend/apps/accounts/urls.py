"""Sign-in routes under /api/auth/ (spec 0001; captcha and 2FA from spec 0015).

The captcha, the token view and the 2FA routes are django-foundation's: the same code
rent-tracker and Eden Tracker run. RAG Lab only decides where they're mounted.
"""

from django.urls import include, path
from foundation.security.views import LoginView
from rest_framework_simplejwt.views import TokenRefreshView

from . import views

urlpatterns = [
    # GET captcha/ — a fresh ALTCHA challenge (public, rate limited).
    path("", include("foundation.security.urls")),
    # SimpleJWT behind the captcha and the per-IP "auth" limit. Someone with 2FA gets
    # {mfa_required, mfa_token, methods} instead of tokens and finishes at mfa/login/.
    path("token/", LoginView.as_view(), name="token_obtain_pair"),
    path("token/refresh/", TokenRefreshView.as_view(), name="token_refresh"),
    path("me/", views.me, name="me"),
    # Two-factor sign-in: manage your own factors (signed in), and the public second step.
    path("mfa/", include("foundation.mfa.urls")),
]
