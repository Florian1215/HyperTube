from rest_framework.permissions import BasePermission


class IsUserOwner(BasePermission):
    def has_object_permission(self, request, view, obj):
        return obj.id == request.user.id


class IsSiteAdmin(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.perm == 'admin'
