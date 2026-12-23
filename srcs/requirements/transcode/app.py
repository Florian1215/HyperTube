import shutil
import traceback
from pathlib import Path

from flask import Flask, request, jsonify
from werkzeug.exceptions import ClientDisconnected, HTTPException

from ffmpeg import convert_pipe_hls

app = Flask(__name__)

base_dir = Path(__file__).parent.parent.parent.parent / 'medias'


def prepare_output_dir(output_dir):
    output_dir.mkdir(parents=True, exist_ok=True)
    # the API container (other user) must be able to delete the stream files
    for directory in (base_dir / 'streams', output_dir.parent, output_dir):
        try:
            directory.chmod(0o777)
        except PermissionError:
            # owned by another user: it was already made world-writable by its owner
            pass
    for pattern in ('*.m3u8', '*.ts', '*.vtt', '*.json', '*.tmp', '*.part'):
        for old_file in output_dir.glob(pattern):
            # ffmpeg may rename its .tmp files meanwhile
            old_file.unlink(missing_ok=True)


@app.errorhandler(Exception)
def handle_error(error):
    """Any unexpected error is sent as JSON, with its message, instead of Flask's HTML page."""
    if isinstance(error, HTTPException):
        return jsonify({'status': 'error', 'error': error.description}), error.code
    traceback.print_exc()
    return jsonify({'status': 'error', 'error': f'{type(error).__name__}: {error}'}), 500


@app.get('/health')
def health():
    missing = [tool for tool in ('ffmpeg', 'ffprobe') if shutil.which(tool) is None]
    if missing:
        return jsonify({'status': 'error', 'error': f"{', '.join(missing)} not found"}), 503
    return jsonify({'status': 'ok'})


@app.post('/transcode')
def transcode():
    language = request.args['preferred_language']
    output_dir = base_dir / 'streams' / request.args['torrent_id']
    playlist = output_dir / 'stream.m3u8'

    try:
        prepare_output_dir(output_dir)
        tracks = convert_pipe_hls(
            reader=request.stream,
            output_dir=output_dir,
            preferred_lang=language,
        )
    except ClientDisconnected:
        # the uploader stopped mid-stream (celery worker restarted or killed)
        print(f"Transcode aborted : {request.args['torrent_id']} upload interrupted by the client", flush=True)
        return jsonify({'status': 'error', 'error': 'upload interrupted'}), 400
    except Exception as e:
        traceback.print_exc()
        # ffmpeg and ffprobe failures are RuntimeErrors that already say where they come from
        error = str(e) if type(e) is RuntimeError else f'{type(e).__name__}: {e}'
        return jsonify({'status': 'error', 'error': error}), 500

    return jsonify({
        'status': 'success',
        'language': language,
        'playlist': str(playlist),
        'tracks': tracks,
    })


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5024)
