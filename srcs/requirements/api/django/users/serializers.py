from django.core.validators import RegexValidator
from rest_framework import serializers
from rest_framework_simplejwt.tokens import RefreshToken

from config.errors import PICTURE_ONLY_UPLOAD, USERNAME_CONTAINS, USER_ALREADY_TAKEN
from users.models import User
from users.pictures import delete_profile_picture
from users.last_login import set_last_login


class UsernameField(serializers.CharField):
    def __init__(self, **kwargs):
        super().__init__(min_length=3, max_length=32, validators=[RegexValidator(regex=r'^[a-zA-Z0-9_]+$', message=USERNAME_CONTAINS)], **kwargs)


def check_username_free(value, user=None):
    # 'nino' can't be created when 'Nino' exists: the login ignores the case
    if User.objects.filter(username__iexact=value).exclude(id=user and user.id).exists():
        raise serializers.ValidationError(USER_ALREADY_TAKEN)
    return value


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'color',
            'profile_picture',
            'created_at'
        ]

        read_only_fields = [
            'id',
            'username',
            'created_at'
        ]


class UserProfileSerializer(UserSerializer):
    is_following = serializers.BooleanField(read_only=True)
    following_count = serializers.IntegerField(read_only=True)
    followers_count = serializers.IntegerField(read_only=True)
    can_see_history = serializers.BooleanField(read_only=True)
    is_blocked = serializers.BooleanField(read_only=True)

    class Meta(UserSerializer.Meta):
        fields = UserSerializer.Meta.fields + ['is_following', 'following_count', 'followers_count', 'can_see_history', 'is_blocked']


class UserSettingsSerializer(UserSerializer):
    username = UsernameField(required=False)

    class Meta(UserSerializer.Meta):
        fields = UserSerializer.Meta.fields + ['preferred_language', 'history_visibility']

    def validate_username(self, value):
        return check_username_free(value, self.instance)

    @staticmethod
    def validate_profile_picture(value):
        if value:
            raise serializers.ValidationError(PICTURE_ONLY_UPLOAD)
        return None

    def update(self, instance, validated_data):
        if 'profile_picture' in validated_data:
            delete_profile_picture(instance)
        return super().update(instance, validated_data)


class UserMeSerializer(serializers.ModelSerializer):
    perm = serializers.CharField(read_only=True)

    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'color',
            'profile_picture',
            'perm',
            'preferred_language',
            'history_visibility',
            'created_at'
        ]


class RegisterSerializer(serializers.ModelSerializer):
    username = UsernameField(write_only=True)
    password = serializers.CharField(write_only=True, min_length=3)
    access = serializers.CharField(read_only=True)
    refresh = serializers.CharField(read_only=True)

    class Meta:
        model = User
        fields = [
            'username',
            'password',
            'access',
            'refresh',
        ]

    @staticmethod
    def validate_username(value):
        return check_username_free(value)

    def create(self, validated_data):
        user = User.objects.create_user(**validated_data)
        refresh = RefreshToken.for_user(user)
        set_last_login(user.id)

        return {
            'access': str(refresh.access_token),
            'refresh': str(refresh),
        }
