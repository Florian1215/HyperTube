import subprocess
import tempfile
import uuid
from pathlib import Path

from django.contrib.admin.views.decorators import staff_member_required
from django.core.files import File
from django.core.files.storage import default_storage
from django.http import JsonResponse
from django.utils.translation import get_language_from_request
from django.views.decorators.http import require_POST
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from updates.models import Update
from updates.serializers import UpdateSerializer

IMAGE_MAX_SIZE_MB = 20
IMAGE_EXTENSIONS = {'.png', '.jpg', '.jpeg', '.gif', '.webp'}
IMAGE_DIR = 'updates'

# videos are converted to an animated WebP: shown like an image (looping, no sound), far lighter than a GIF
VIDEO_MAX_SIZE_MB = 500
VIDEO_EXTENSIONS = {'.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'}
VIDEO_MAX_SECONDS = 30
VIDEO_MAX_WIDTH = 960
VIDEO_FPS = 15
VIDEO_QUALITY = 70


class CurrentUpdateApiView(APIView):
    """The update announced right now, if any: the most recent one published less than 7 days ago."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        update = Update.objects.announced().prefetch_related('translations').first()
        if update is None:
            return Response({'update': None})
        lang = get_language_from_request(request)[:2]
        return Response({'update': UpdateSerializer(update, context={'lang': lang}).data})


def convert_video(file):
    """Converts an uploaded video to a looping animated WebP, without sound; returns its storage path."""
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / f'source{Path(file.name).suffix.lower()}'
        with open(source, 'wb') as out:
            for chunk in file.chunks():
                out.write(chunk)
        output = Path(tmp) / 'output.webp'
        process = subprocess.run([
            'ffmpeg', '-v', 'error', '-i', str(source),
            '-t', str(VIDEO_MAX_SECONDS), '-an',
            '-vf', f"fps={VIDEO_FPS},scale='min({VIDEO_MAX_WIDTH},iw)':-2:flags=lanczos",
            '-c:v', 'libwebp_anim', '-loop', '0', '-quality', str(VIDEO_QUALITY), '-compression_level', '4',
            str(output),
        ], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if process.returncode != 0 or not output.is_file():
            raise RuntimeError(process.stderr.decode(errors='replace').strip() or 'conversion failed')
        with open(output, 'rb') as converted:
            return default_storage.save(f'{IMAGE_DIR}/{uuid.uuid4().hex}.webp', File(converted))


@staff_member_required
@require_POST
def upload_image(request):
    """Images, GIFs and videos dropped in the admin markdown editor; videos are converted to an animated WebP."""
    file = request.FILES.get('image')
    extension = Path(file.name).suffix.lower() if file else ''
    if extension in VIDEO_EXTENSIONS:
        if file.size > VIDEO_MAX_SIZE_MB * 1024 * 1024:
            return JsonResponse({'error': f'The video must be smaller than {VIDEO_MAX_SIZE_MB} MB.'}, status=400)
        try:
            path = convert_video(file)
        except RuntimeError as exc:
            print(f'Update video conversion failed: {exc}', flush=True)
            return JsonResponse({'error': 'The video could not be converted.'}, status=400)
        return JsonResponse({'url': default_storage.url(path)})
    if file is None or extension not in IMAGE_EXTENSIONS:
        return JsonResponse({'error': 'Only PNG, JPEG, GIF and WEBP images, or MP4, MOV, M4V, WEBM, MKV and AVI videos are accepted.'}, status=400)
    if file.size > IMAGE_MAX_SIZE_MB * 1024 * 1024:
        return JsonResponse({'error': f'The image must be smaller than {IMAGE_MAX_SIZE_MB} MB.'}, status=400)
    path = default_storage.save(f'{IMAGE_DIR}/{uuid.uuid4().hex}{extension}', file)
    return JsonResponse({'url': default_storage.url(path)})
