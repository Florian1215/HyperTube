"""The subtitles of a stream: the ones of the video, and the ones an admin adds to it, with the delay the admin gave them.

Both are applied when the files of the stream are served, so every player (website, native iOS player, TV apps) has them
without anything to do: they are kept in the database since the files of a stream are deleted with its download."""
import codecs
import json
import re

from django.conf import settings
from rest_framework.exceptions import ValidationError

from config.errors import SUBTITLE_FILE_INVALID
from torrents.models import StreamSubtitle

TRACKS_FILE = 'tracks.json'
TIME = r'(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3}'
TIMING_RE = re.compile(rf'^[ \t]*({TIME})[ \t]*-->[ \t]*({TIME})(.*)$', re.MULTILINE)


def get_stream_id(directory):
    return directory.relative_to(settings.STREAM_DIR.resolve()).as_posix()


def parse_time(time):
    """The seconds of a WebVTT or SubRip time: [hours:]minutes:seconds"""
    seconds = 0
    for part in time.replace(',', '.').split(':'):
        seconds = seconds * 60 + float(part)
    return seconds


def format_time(seconds):
    milliseconds = round(seconds * 1000)
    minutes, milliseconds = divmod(milliseconds, 60_000)
    return f'{minutes // 60:02}:{minutes % 60:02}:{milliseconds // 1000:02}.{milliseconds % 1000:03}'


def decode(content):
    if content.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return content.decode('utf-16')
    try:
        return content.decode('utf-8-sig')
    except UnicodeDecodeError:
        # the old .srt files made on Windows
        return content.decode('cp1252', errors='replace')


def convert_to_vtt(content):
    """The WebVTT of a .srt or .vtt file, with only its cues."""
    try:
        text = decode(content)
    except UnicodeDecodeError as exc:
        raise ValidationError({'detail': SUBTITLE_FILE_INVALID}) from exc
    text = text.replace('\r\n', '\n').replace('\r', '\n').replace('\0', '')
    cues = []
    for block in re.split(r'\n[ \t]*\n', text):
        timing = TIMING_RE.search(block)
        if timing is None:
            continue
        start, end = parse_time(timing[1]), parse_time(timing[2])
        lines = re.sub(r'</?font[^>]*>|\{\\[^}]*\}', '', block[timing.end():], flags=re.IGNORECASE).strip()
        if lines and end > start:
            cues.append((start, end, lines))
    if not cues:
        raise ValidationError({'detail': SUBTITLE_FILE_INVALID})
    blocks = [f'{format_time(start)} --> {format_time(end)}\n{lines}' for start, end, lines in sorted(cues, key=lambda cue: cue[0])]
    return '\n\n'.join(['WEBVTT', *blocks]) + '\n\n'


def shift_vtt(content, offset):
    """The cues displayed later, or sooner with a negative offset: the ones that would end before the video are removed."""
    if not offset:
        return content
    # the separators are kept: the file of a stream still being transcoded can end in the middle of a cue
    parts = re.split(r'(\n{2,})', content.replace('\r', ''))
    shifted = []
    for block, separator in zip(parts[::2], [*parts[1::2], '']):
        timing = TIMING_RE.search(block)
        if timing is not None:
            start, end = parse_time(timing[1]) + offset, parse_time(timing[2]) + offset
            if end <= 0:
                continue
            block = f'{block[:timing.start()]}{format_time(max(0, start))} --> {format_time(end)}{timing[3]}{block[timing.end():]}'
        shifted.append(block + separator)
    return ''.join(shifted)


def read_tracks(directory):
    """The tracks of the video, None when its transcode has not started."""
    try:
        tracks = json.loads((directory / TRACKS_FILE).read_text(encoding='utf-8'))
    except (FileNotFoundError, ValueError):
        return None
    return {'audio': tracks.get('audio', []), 'subtitles': tracks.get('subtitles', [])}


def get_subtitles(directory):
    """The (track, saved subtitle or None) of a stream. The added ones are first: the players choose the first one of a language."""
    tracks = read_tracks(directory)
    saved = {subtitle.file: subtitle for subtitle in StreamSubtitle.objects.filter(stream_id=get_stream_id(directory)).defer('content').order_by('id')}
    added = [({'language': s.language, 'title': '', 'forced': False, 'file': s.file}, s) for s in saved.values() if s.is_added]
    return added + [(track, saved.get(track['file'])) for track in (tracks['subtitles'] if tracks else [])]


def get_tracks(directory):
    """The content of tracks.json with the added subtitles, None when the transcode has not started."""
    tracks = read_tracks(directory)
    if tracks is None:
        return None
    return {**tracks, 'subtitles': [track for track, _ in get_subtitles(directory)]}


def read_subtitle(directory, filename, live=False, raw=False):
    """The WebVTT of a subtitle with its delay, or without it (raw). While transcoding, ffmpeg writes in the .part file (live)
    and the other one is a copy, late by a few seconds."""
    subtitle = StreamSubtitle.objects.filter(stream_id=get_stream_id(directory), file=filename).first()
    if subtitle is not None and subtitle.is_added:
        content = subtitle.content
    else:
        path = directory / filename
        part = path.with_name(path.name + '.part')
        content = (part if live and part.is_file() else path).read_text(encoding='utf-8', errors='replace')
    return shift_vtt(content, subtitle.offset) if subtitle is not None and not raw else content
