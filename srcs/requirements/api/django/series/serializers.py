from rest_framework import serializers

from medias.progress import MediaProgressMixin, get_season_progress, get_season_watched_by
from series.fetch import get_or_fetch_season_lang
from series.models import Season, Episode, EpisodeLanguage


class EpisodeSerializer(MediaProgressMixin, serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    overview = serializers.SerializerMethodField()
    watched_by = serializers.SerializerMethodField()

    class Meta:
        model = Episode
        fields = '__all__'

    def get_obj(self, obj):
        return EpisodeLanguage.objects.get(episode=obj, lang=self.context['lang'])

    def get_name(self, obj):
        return self.get_obj(obj).name

    def get_overview(self, obj):
        return self.get_obj(obj).overview

    def get_watched_by(self, obj):
        seasons = self.context.setdefault('season_watched_by', {})
        if obj.season_id not in seasons:
            seasons[obj.season_id] = get_season_watched_by(self.context['request'].user, obj.season)
        return seasons[obj.season_id].get(obj.id, [])


class SeasonSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    overview = serializers.SerializerMethodField()
    episodes = EpisodeSerializer(many=True)
    complete = serializers.SerializerMethodField()
    pourcent = serializers.SerializerMethodField()

    class Meta:
        model = Season
        fields = '__all__'

    def get_progress(self, obj):
        if not self.context['user_history']:
            return {'complete': False, 'pourcent': 0}
        return get_season_progress(obj, self.context['user_history'])

    def get_complete(self, obj):
        return self.get_progress(obj)['complete']

    def get_pourcent(self, obj):
        return self.get_progress(obj)['pourcent']

    def get_name(self, obj):
        return get_or_fetch_season_lang(obj, self.context['lang']).name

    def get_overview(self, obj):
        return get_or_fetch_season_lang(obj, self.context['lang']).overview


class SmallEpisodeSerializer(serializers.ModelSerializer):
    season_number = serializers.IntegerField(source='season.season_number')
    name = serializers.SerializerMethodField()

    class Meta:
        model = Episode
        fields = ['id', 'season_number', 'episode_number', 'poster_url', 'name']

    def get_name(self, obj):
        names = {language.lang: language.name for language in obj.languages.all()}
        return names.get(self.context.get('lang')) or next(iter(names.values()), '')


class ViewedEpisodeSerializer(SmallEpisodeSerializer):
    views = serializers.ListField(child=serializers.DateTimeField(allow_null=True), source='viewed')
    pourcent = serializers.IntegerField()

    class Meta(SmallEpisodeSerializer.Meta):
        fields = SmallEpisodeSerializer.Meta.fields + ['views', 'pourcent']
