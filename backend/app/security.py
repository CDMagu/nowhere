"""Local-browser boundary, bounded API bodies, and production response headers."""
import asyncio
import base64
import hashlib
import re
from pathlib import Path
from urllib.parse import urlsplit
from starlette.responses import JSONResponse

MAX_BODY_BYTES = 64 * 1024
LOCAL_HOST = re.compile(r'^(localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?$', re.IGNORECASE)

def origin_tuple(value):
    try:
        parsed = urlsplit(value)
        if parsed.scheme not in {'http', 'https'} or not parsed.hostname or parsed.username or parsed.password or parsed.path not in {'', '/'} or parsed.query or parsed.fragment:
            return None
        return parsed.scheme, parsed.hostname.lower(), parsed.port or (443 if parsed.scheme == 'https' else 80)
    except ValueError:
        return None

def csv_safe(value):
    if isinstance(value, str) and (value.startswith(('\t', '\r', '\n')) or value.lstrip().startswith(('=', '+', '-', '@'))):
        return "'" + value
    return value

def content_security_policy():
    # Hash the appearance bootstrap instead of permitting arbitrary inline scripts.
    index = Path(__file__).resolve().parents[2] / 'frontend' / 'dist' / 'index.html'
    hashes = []
    if index.is_file():
        for script in re.findall(r'<script(?:\s[^>]*)?>(.*?)</script>', index.read_text(), re.DOTALL):
            if script:
                digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
                hashes.append(f"'sha256-{digest}'")
    return "; ".join(["default-src 'self'", "script-src 'self' " + ' '.join(hashes), "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"])

class LocalSecurityMiddleware:
    def __init__(self, app):
        self.app = app
        self.csp = content_security_policy()

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        headers = {}
        for key, value in scope['headers']:
            headers.setdefault(key.lower(), []).append(value.decode('latin1'))
        is_api = scope.get('path', '').startswith('/api/')
        async def secured_send(message):
            if message['type'] == 'http.response.start':
                extra = [(b'x-content-type-options', b'nosniff'), (b'referrer-policy', b'no-referrer'), (b'x-frame-options', b'DENY'), (b'content-security-policy', self.csp.encode()), (b'permissions-policy', b'camera=(), microphone=(), geolocation=()'), (b'cross-origin-resource-policy', b'same-origin')]
                if is_api: extra.append((b'cache-control', b'no-store'))
                message = {**message, 'headers': message.get('headers', []) + extra}
            await send(message)
        async def reject(code, message):
            await JSONResponse({'detail': message}, status_code=code)(scope, receive, secured_send)
        hosts = headers.get(b'host', [])
        if len(hosts) != 1 or not (match := LOCAL_HOST.fullmatch(hosts[0])) or (match[2] and not 1 <= int(match[2]) <= 65535):
            return await reject(400, 'Invalid local Host header.')
        if is_api:
            origins = headers.get(b'origin', [])
            own = origin_tuple(f"{scope.get('scheme', 'http')}://{hosts[0]}")
            if origins and (len(origins) != 1 or origin_tuple(origins[0]) != own):
                return await reject(403, 'Cross-origin API request rejected.')
            if headers.get(b'sec-fetch-site', [''])[0] in {'cross-site', 'same-site'}:
                return await reject(403, 'Cross-origin API request rejected.')
        if is_api and scope['method'] in {'POST', 'PUT', 'PATCH'}:
            lengths = headers.get(b'content-length', [])
            if len(lengths) > 1 or (lengths and not lengths[0].isdigit()):
                return await reject(400, 'Invalid Content-Length.')
            if lengths and int(lengths[0]) > MAX_BODY_BYTES:
                return await reject(413, 'Request body is too large.')
            content_types = headers.get(b'content-type', [])
            if content_types and (len(content_types) != 1 or content_types[0].split(';', 1)[0].strip().lower() != 'application/json'):
                return await reject(415, 'Use application/json for API requests.')
            async def read_body():
                body = bytearray()
                while True:
                    message = await receive()
                    if message['type'] == 'http.disconnect': return None
                    body.extend(message.get('body', b''))
                    if len(body) > MAX_BODY_BYTES: raise OverflowError
                    if not message.get('more_body', False): return bytes(body)
            try:
                body = await asyncio.wait_for(read_body(), timeout=10)
            except OverflowError:
                return await reject(413, 'Request body is too large.')
            except TimeoutError:
                return await reject(408, 'Request body timed out.')
            if body is None: return
            delivered = False
            original_receive = receive
            async def replay():
                nonlocal delivered
                if not delivered:
                    delivered = True
                    return {'type': 'http.request', 'body': body, 'more_body': False}
                return await original_receive()
            receive = replay
        await self.app(scope, receive, secured_send)
