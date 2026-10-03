import asyncio
import os
import stat
from pathlib import Path
import pytest
from backend.app import store, sync
from backend.app.garmin import GarminError, adapter, decode_result
from backend.app.security import MAX_BODY_BYTES, csv_safe
from mcp.types import CallToolResult, TextContent

@pytest.mark.parametrize('origin', ['http://localhost:9999','https://localhost','null','http://localhost.evil.example','http://attacker@localhost','http://[broken'])
def test_full_origin_boundary_for_read_and_write(client, origin):
    profile = client.get('/api/status').json()['profile']
    for method, path in [('get','/api/backup'),('get','/api/activities/1?source=live&refresh=true'),('put','/api/profile')]:
        assert getattr(client,method)(path,headers={'Origin':origin},**({'json':profile} if method=='put' else {})).status_code == 403
    assert client.get('/api/status').json()['profile'] == profile

def test_same_origin_and_fetch_metadata(client):
    assert client.get('/api/status',headers={'Origin':'http://localhost:80','Sec-Fetch-Site':'same-origin'}).status_code == 200
    for site in ['cross-site','same-site']:
        assert client.get('/api/export',headers={'Sec-Fetch-Site':site}).status_code == 403

@pytest.mark.parametrize('host', ['testserver','localhost/evil','localhost:99999','localhost:abc','127.0.0.1.evil.example'])
def test_host_validation(client, host):
    assert client.get('/api/status',headers={'Host':host}).status_code == 400

def test_security_headers_and_no_cache_on_errors(client):
    response = client.get('/api/status')
    assert response.headers['X-Frame-Options'] == 'DENY'
    policy = response.headers['Content-Security-Policy']
    assert "frame-ancestors 'none'" in policy and "object-src 'none'" in policy
    assert "script-src 'self'" in policy and "script-src 'self' 'unsafe-inline'" not in policy
    assert response.headers['Cross-Origin-Resource-Policy'] == 'same-origin'
    denied = client.get('/api/backup',headers={'Origin':'https://attacker.example'})
    assert denied.headers['Cache-Control'] == 'no-store'

def test_body_limits_and_non_json_forms(client):
    before=client.get('/api/status').json()['profile']
    assert client.put('/api/profile',content=b'x'*(MAX_BODY_BYTES+1),headers={'Content-Type':'application/json'}).status_code==413
    # Declaring a short length must not evade the actual streamed byte limit.
    assert client.put('/api/profile',content=b'x'*(MAX_BODY_BYTES+1),headers={'Content-Type':'application/json','Content-Length':'1'}).status_code==413
    assert client.put('/api/profile',content='{}',headers={'Content-Type':'text/plain'}).status_code==415
    assert client.get('/api/status').json()['profile']==before

@pytest.mark.parametrize('text',['=SUM(1,1)',' +cmd','\t=cmd','\r=cmd','\n=cmd','  @cmd','-cmd'])
def test_csv_formula_neutralization(text):
    assert csv_safe(text)=="'"+text
    assert csv_safe('Easy run')=='Easy run'
    assert csv_safe(42)==42

def test_oversized_mcp_result_rejected():
    result=CallToolResult(content=[TextContent(type='text',text='x'*(8*1024*1024+1))])
    with pytest.raises(GarminError) as caught:decode_result(result)
    assert caught.value.code=='response_too_large'

@pytest.mark.parametrize('url',['http://example.com/mcp','https://user:secret@example.com/mcp','file:///etc/passwd','https://example.com/mcp#fragment'])
def test_unsafe_remote_mcp_configuration(db,monkeypatch,url):
    monkeypatch.setenv('GARMIN_MCP_URL',url)
    async def check():
        async with adapter():pass
    with pytest.raises(GarminError) as caught:asyncio.run(check())
    assert caught.value.code=='configuration' and 'secret' not in str(caught.value)

def test_private_storage_and_symlink_rejection(db,monkeypatch):
    if os.name=='nt':pytest.skip('POSIX permissions')
    assert stat.S_IMODE(store.DATA_DIR.stat().st_mode)==0o700
    assert stat.S_IMODE(store.DB_PATH.stat().st_mode)==0o600
    victim=db/'victim.sqlite3';victim.write_text('untouched')
    link=db/'linked.sqlite3';link.symlink_to(victim)
    monkeypatch.setattr(store,'DB_PATH',link)
    with pytest.raises(RuntimeError):
        with store.connect():pass
    assert victim.read_text()=='untouched'

def test_invalid_dates_are_validation_errors(client):
    for end in ['0001-01-01','9999-12-31']:
        assert client.get('/api/dashboard',params={'end':end,'timeframe':'year'}).status_code==422
    assert client.post('/api/sync',json={'start_date':'0001-01-01','end_date':'0001-01-02'}).status_code==422

def test_garmin_operations_are_serialized(client):
    async def check():
        async with sync.operation_lock:
            # Holding the mutex must prevent an additional MCP operation from being launched.
            return client.post('/api/connection').status_code
    assert asyncio.run(check())==409

def test_malformed_imported_values_do_not_break_analytics():
    from backend.app.analytics import normalize, summarize
    activity=normalize({'id':'safe','name':{'unexpected':'object'},'start_time':['bad'],'type':'running','distance_meters':'not a number','duration_seconds':float('inf'),'avg_hr_bpm':True})
    assert activity['name']=='Untitled activity' and activity['start_time']==''
    result=summarize([activity])
    assert result['distance_meters'] is None and result['duration_seconds'] is None and result['avg_hr_bpm'] is None
