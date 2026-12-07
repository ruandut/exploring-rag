from django.conf import settings
from django.contrib import admin
from django.urls import include, path, re_path
from foundation.security.login import protect_admin_login

from apps.core.views import spa

# The Django admin's login gets the same captcha, and an "Authentication code" field for
# people with two-factor sign-in (django-foundation, spec 0015).
protect_admin_login()

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("apps.core.urls")),
    path("api/auth/", include("apps.accounts.urls")),
    path("api/jobs/", include("apps.jobs.urls")),
    path("api/providers/", include("apps.providers.urls")),
    path("api/library/", include("apps.library.urls")),
    path("api/agents/", include("apps.agents.urls")),
    path("api/chat/", include("apps.chat.urls")),
    path("api/evals/", include("apps.evals.urls")),
    path("api/benchmarks/", include("apps.benchmarks.urls")),
    path("api/rag/", include("apps.rag.urls")),
]

# Production image only: client-side routes (/chat, /library, ...) all load the SPA. API, admin,
# static and websocket paths are left alone, so an unknown /api/... is still a real 404.
SPA_ROUTE = r"^(?!(?:api|admin|static|ws)(?:/|$)).*$"
if settings.SPA_INDEX.exists():
    urlpatterns.append(re_path(SPA_ROUTE, spa))
