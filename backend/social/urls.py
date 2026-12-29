"""URLs of the Social tab's API, mounted at /api/admin/social/ (IsAdminUser-gated)."""
from django.urls import path

from social import api

urlpatterns = [
    path("posts/", api.posts, name="admin-social-posts"),
    path("posts/<int:pk>/", api.post_detail, name="admin-social-post"),
    path("posts/<int:pk>/upload/", api.post_upload, name="admin-social-upload"),
    path("local-upload/<path:key>", api.local_upload, name="admin-social-local-upload"),
    path("variants/<int:pk>/", api.variant_detail, name="admin-social-variant"),
    path("variants/<int:pk>/metrics/", api.variant_metrics, name="admin-social-metrics"),
    path("stats/", api.stats, name="admin-social-stats"),
]
