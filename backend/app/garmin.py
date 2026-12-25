"""MCP adapter with a strict read allowlist and bounded requests."""
import asyncio
import json
import os
from urllib.parse import urlsplit
import shutil
import sys
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import Path
from . import credentials
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from mcp.client.streamable_http import streamablehttp_client

ALLOWED = {'get_activities_by_date', 'get_activity', 'get_activity_splits', 'get_activity_hr_in_timezones',
    'get_activity_exercise_sets', 'get_devices', 'get_user_profile', 'get_full_name', 'get_stats', 'get_sleep_summary', 'get_hrv_data',
    'get_training_readiness', 'get_training_status', 'get_lactate_threshold', 'get_personal_record',
    'get_race_predictions', 'get_body_composition', 'get_respiration_summary', 'get_spo2_data',
    'get_endurance_score', 'get_hill_score', 'get_running_tolerance', 'get_training_load_balance', 'get_heart_rate_zones', 'get_recovery_time_remaining', 'get_fitnessage_data'}

class GarminError(Exception):
    def __init__(self, message, code='upstream', retryable=False):
        super().__init__(message)
        self.code, self.retryable = code, retryable

class NoData(GarminError):
    def __init__(self, message='No recorded data returned.', code='no_data'):
        super().__init__(message, code)

class UnsupportedMetric(NoData):
    def __init__(self):
        super().__init__('This device does not support this metric.', 'unsupported')

def classify_error(text):
    # Inspect upstream text, but never reflect it into a response or persisted warning.
    value = str(text).lower()
    if any(x in value for x in ('does not support', 'not supported', 'unsupported metric')):
        return UnsupportedMetric()
    if value.startswith(('no ', 'not found')):
        return NoData()
    if any(x in value for x in ('429', 'rate limit', 'too many requests')):
        return GarminError('Garmin is rate limiting requests. Wait before retrying; repeated login attempts will not help.', 'rate_limited')
    if any(x in value for x in ('401', 'unauthorized', 'authentication failed', 'token expired', 'expired token', 'not authenticated')):
        return GarminError('Garmin authentication has expired. Run the authentication command in Settings.', 'authentication')
    if any(x in value for x in ('403', 'forbidden', 'access denied')):
        return GarminError('Garmin denied access to this metric. Check account permissions; this does not prove device incompatibility.', 'access_denied')
    if any(x in value for x in ('timeout', 'timed out')):
        return GarminError('Garmin took too long to respond. Retry this request later.', 'timeout', True)
    if any(x in value for x in ('connection refused', 'connection reset', '502', '503', '504')):
        return GarminError('Garmin is temporarily unavailable. Retry later.', 'unavailable', True)
    return GarminError('Garmin could not return this metric. Other recorded data remains available; retry later or update Garmin MCP.', 'upstream')

def decode_result(result):
    parts = [c.text for c in result.content if getattr(c, 'type', None) == 'text']
    if sum(len(part) for part in parts) > 8 * 1024 * 1024:
        raise GarminError('Garmin returned too much data for one request.', 'response_too_large')
    text = '\n'.join(parts)
    if result.isError:
        raise classify_error(text)
    try:
        value = json.loads(text)
    except (ValueError, TypeError):
        raise classify_error(text)
    if isinstance(value, dict) and ('error' in value or value.get('status') == 'error'):
        raise classify_error(value.get('error') or value.get('message') or '')
    return value

class Adapter:
    def __init__(self, session, names):
        self.session, self.names = session, names

    async def call(self, name, args=None):
        if name not in ALLOWED:
            raise GarminError('This tool is not permitted.')
        if name not in self.names:
            raise NoData('This MCP version does not expose the metric.', 'unavailable_tool')
        for attempt in range(2):
            try:
                result = await self.session.call_tool(name, args or {}, read_timeout_seconds=timedelta(seconds=100))
                return decode_result(result)
            except Exception as exc:
                error = exc if isinstance(exc, GarminError) else classify_error(exc)
                if not error.retryable or attempt:
                    raise error from exc
                await asyncio.sleep(1)

@asynccontextmanager
async def _adapter():
    url = os.getenv('GARMIN_MCP_URL', '').strip()
    if url:
        try:
            parsed = urlsplit(url)
            if parsed.username or parsed.password or parsed.fragment or not parsed.hostname or parsed.scheme not in {'http', 'https'}:
                raise ValueError
            if parsed.scheme == 'http' and parsed.hostname not in {'localhost', '127.0.0.1', '::1'}:
                raise ValueError
            parsed.port  # Reject invalid ports before starting a connection.
        except ValueError:
            raise GarminError('Use HTTPS for remote MCP servers, or HTTP on localhost. Do not embed credentials in the URL.', 'configuration') from None
        transport = streamablehttp_client(url, timeout=timedelta(seconds=30), sse_read_timeout=timedelta(seconds=100))
    else:
        command = os.getenv('GARMIN_MCP_COMMAND', 'garmin-mcp')
        executable = shutil.which(command)
        if not executable and command == 'garmin-mcp':
            sibling = Path(sys.executable).parent / ('garmin-mcp.exe' if os.name == 'nt' else 'garmin-mcp')
            if sibling.is_file():
                executable = str(sibling)
        if not executable and Path(command).is_file():
            executable = command
        if not executable:
            raise GarminError('Garmin MCP is not installed. Follow the connection instructions in Settings.')
        inherited = {'PATH', 'HOME', 'USER', 'LOGNAME', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'REQUESTS_CA_BUNDLE', 'CURL_CA_BUNDLE', 'HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY'}
        env = {key: value for key, value in os.environ.items() if key.upper() in inherited}
        env['GARMIN_ENABLED_TOOLS'] = ','.join(sorted(ALLOWED))
        env['GARMIN_MCP_TRANSPORT'] = 'stdio'
        env['GARMIN_MCP_CALL_TIMEOUT'] = '90'
        env['GARMINTOKENS'] = str(credentials.token_dir())
        # Authentication occurs in the dedicated terminal command, never via browser passwords.
        env.pop('GARMIN_EMAIL', None); env.pop('GARMIN_PASSWORD', None)
        transport = stdio_client(StdioServerParameters(command=executable, env=env))
    call_error = None
    try:
        async with transport as streams:
            async with ClientSession(streams[0], streams[1], read_timeout_seconds=timedelta(seconds=100)) as session:
                await asyncio.wait_for(session.initialize(), timeout=40)
                tools = await session.list_tools()
                try:
                    yield Adapter(session, {tool.name for tool in tools.tools})
                except GarminError as exc:
                    # The SDK's task groups wrap exceptions raised during teardown.
                    # Keep classified tool errors out of that teardown path.
                    call_error = exc
    except GarminError:
        raise
    except Exception as exc:
        error = classify_error(exc)
        if error.code == 'upstream':
            error = GarminError('Unable to connect to Garmin MCP. Check the configured server and installation in Settings.', 'connection')
        raise error from exc
    if call_error is not None:
        raise call_error


@asynccontextmanager
async def adapter():
    try:
        with credentials.lock():
            credentials.require_access()
            credentials.prepare()
            async with _adapter() as client:
                yield client
    except credentials.CredentialBusy as exc:
        raise GarminError(str(exc), 'busy') from None
    except credentials.CredentialError as exc:
        raise GarminError(str(exc), 'authentication') from None
    except OSError:
        raise GarminError('Garmin credential storage needs attention. Open Settings and run scripts/auth.py to reconnect.', 'authentication') from None
