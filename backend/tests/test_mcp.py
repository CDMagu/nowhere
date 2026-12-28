import ast
import asyncio
import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace
import pytest
from mcp.types import CallToolResult, TextContent
from backend.app.garmin import ALLOWED, Adapter, GarminError, NoData, adapter, decode_result

def result(text):
    return CallToolResult(content=[TextContent(type='text', text=text)])

def test_mcp_text_failures_are_not_successful_records():
    with pytest.raises(NoData): decode_result(result('No sleep data found for date'))
    with pytest.raises(GarminError): decode_result(result('Error: login failed with password=do-not-expose'))
    assert decode_result(result('{"distance_meters":5000}'))['distance_meters'] == 5000

def test_tool_write_allowlist():
    client = Adapter(None, {'set_activity_name'})
    with pytest.raises(GarminError): asyncio.run(client.call('set_activity_name', {}))

def test_allowlist_matches_pinned_upstream_if_installed():
    spec = importlib.util.find_spec('garmin_mcp')
    if not spec: pytest.skip('Install requirements-garmin.txt to check upstream tool contracts')
    available = set()
    for file in Path(spec.origin).parent.glob('*.py'):
        for node in ast.walk(ast.parse(file.read_text())):
            if isinstance(node, ast.AsyncFunctionDef): available.add(node.name)
    assert not (ALLOWED - available)

def test_real_mcp_stdio_roundtrip(db, tmp_path, monkeypatch):
    # Real SDK client/server transport; no Garmin account or network required.
    script = tmp_path / 'fake-mcp'
    script.write_text(f'''#!{sys.executable}
import json
from mcp.server.fastmcp import FastMCP
app = FastMCP('Fixture')
@app.tool()
def get_devices() -> str:
    return json.dumps([{{'device_name': 'Fixture watch'}}])
@app.tool()
def get_activity_exercise_sets(activity_id: int) -> str:
    if activity_id == 429:
        return 'Error retrieving activity exercise sets: 429 Too many requests'
    return 'No exercise sets found for activity'
if __name__ == '__main__': app.run(transport='stdio')
''')
    script.chmod(0o700)
    # Invoke the fixture through Python so it also works on a noexec /tmp mount.
    # Keep the real adapter/session/transport; only substitute fixture invocation.
    from mcp import StdioServerParameters
    from backend.app import garmin
    real_stdio = garmin.stdio_client
    def fixture_stdio(parameters):
        assert 'UNRELATED_APP_SECRET' not in parameters.env
        assert 'GARMIN_PASSWORD' not in parameters.env
        return real_stdio(StdioServerParameters(command=sys.executable, args=[str(script)], env=parameters.env))
    monkeypatch.setenv('UNRELATED_APP_SECRET', 'never-inherit')
    monkeypatch.setenv('GARMIN_PASSWORD', 'never-inherit')
    monkeypatch.setattr(garmin, 'stdio_client', fixture_stdio)
    monkeypatch.setenv('GARMIN_MCP_COMMAND', str(script))
    monkeypatch.delenv('GARMIN_MCP_URL', raising=False)
    async def check():
        async with adapter() as client:
            assert 'get_devices' in client.names
            assert (await client.call('get_devices'))[0]['device_name'] == 'Fixture watch'
            with pytest.raises(NoData): await client.call('get_sleep_summary', {'date':'2026-10-01'})
    asyncio.run(check())

    async def strength_reply(activity_id):
        async with adapter() as client:
            await client.call('get_activity_exercise_sets', {'activity_id': activity_id})

    with pytest.raises(NoData) as caught:
        asyncio.run(strength_reply(42))
    assert caught.value.code == 'no_data'
    with pytest.raises(GarminError) as caught:
        asyncio.run(strength_reply(429))
    assert caught.value.code == 'rate_limited'

@pytest.mark.parametrize('text,code', [('Your device does not support this metric.', 'unsupported'), ('Mobile login returned 429 password=secret', 'rate_limited'), ('401 unauthorized token=secret', 'authentication'), ('403 forbidden', 'access_denied'), ('Error retrieving endurance score: NoneType has no attribute get', 'upstream')])
def test_safe_specific_error_categories(text, code):
    with pytest.raises(GarminError) as caught:
        decode_result(result(text))
    assert caught.value.code == code
    assert 'secret' not in str(caught.value)
    if code != 'authentication': assert 'authentication has expired' not in str(caught.value)

def test_non_transient_errors_are_not_retried():
    class Session:
        calls = 0
        async def call_tool(self, *args, **kwargs):
            self.calls += 1
            return result('Your device does not support this metric.')
    session = Session()
    with pytest.raises(NoData): asyncio.run(Adapter(session, {'get_running_tolerance'}).call('get_running_tolerance'))
    assert session.calls == 1

def test_unsupported_metrics_are_information_not_sync_failures(db):
    from backend.app import sync, store
    from backend.app.garmin import UnsupportedMetric
    class Client:
        async def call(self, *args): raise UnsupportedMetric()
    assert asyncio.run(sync.optional(Client(), 'get_running_tolerance')) is None
    assert sync.state['warnings'] == []
    assert store.setting('metric_statuses')['get_running_tolerance']['state'] == 'unsupported'

def test_rate_limit_stops_optional_collection_and_preserves_records(db):
    from backend.app import sync, store
    store.put('live','activity','saved',{'id':'saved','name':'Existing session'})
    class Client:
        async def call(self, *args):
            raise GarminError('Garmin is rate limiting requests. Wait before retrying.', 'rate_limited')
    with pytest.raises(GarminError) as caught:
        asyncio.run(sync.optional(Client(), 'get_stats'))
    assert caught.value.code == 'rate_limited'
    assert store.get('live','activity','saved')['name'] == 'Existing session'
    assert store.setting('metric_statuses')['get_stats']['state'] == 'rate_limited'
