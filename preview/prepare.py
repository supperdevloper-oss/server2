"""Emit only sanitized program assets to the preview server via a private pipe.
No hosting filesystem is extracted, mounted in PHP, or served over HTTP.
"""
import base64
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'tools'))
from build_mobile_update import ROOT, fix_index, js, replace_exact, replace_section
from build_tracking_update import add_tracking
from build_digylog_view import view_api, view_index

KEY = 'paraveda-preview-only'


def sub_once(pattern, replacement, text):
    result, n = re.subn(pattern, replacement, text)
    if n != 1:
        raise ValueError('Unsupported input bundle: preview redaction failed')
    return result


def preview_index(text):
    text = view_index(add_tracking(fix_index(text)))
    text = sub_once(r'\bRd="[a-f0-9]+"', 'Rd="' + KEY + '"', text)
    text = replace_section(text, ',k4=[', ',ug=ee.createContext(null)', ',k4=[]')
    text = replace_section(text, ',vp=[', ',dg=ee.createContext(null)', ',vp=[]')
    text = replace_section(text, 'const b4=[', ',A4=[]', 'const b4=[],y4={}')
    text = replace_section(text, 'const s_=[[', ',l_=e=>', 'const s_=[],k2=[],D2=[]')
    # The bundled UI itself contains legacy sample spreadsheets (including
    # customer rows), independent of crm_data.json. Never ship/serve those rows.
    start, end = text.index(',wj={headers:['), text.index(',px={', text.index(',wj={headers:['))
    sheets = re.findall(r'(\w+)=\{headers:(\[[^\]]+\]),rows:', text[start:end])
    if len(sheets) != 10:
        raise ValueError('Unexpected sheet schema')
    text = text[:start] + ''.join(',' + k + '={headers:' + h + ',rows:[]}' for k,h in sheets) + text[end:]
    if re.search(r'''["'](?:0|\+?212)[567]\d{8}["']''', text):
        raise ValueError('Unexpected embedded phone data')
    text = replace_exact(text, '<script src="push.js?v=106" defer></script>', '')
    # The preview-only role switch goes through the actual React login method
    # and fixture credentials. No session forging or production login changes.
    accounts = json.loads((HERE / 'accounts.json').read_text())
    hook = '''const previewTried=ee.useRef(false);ee.useEffect(()=>{
      if(previewTried.current)return;previewTried.current=true;
      const who=new URLSearchParams(location.search).get('demo')==='agent'?1:0;
      const acct=ACCOUNTS[who]; if(u.currentUser?.username===acct.username)return;
      if(u.currentUser)u.logout(); u.login(acct.username,acct.password);
    },[]);'''.replace('ACCOUNTS', json.dumps(accounts, ensure_ascii=False))
    text = replace_exact(text, 'return s.jsx(ug.Provider,', hook + 'return s.jsx(ug.Provider,')
    return text


def main():
    # Positive allowlist: never add archive globs (logs, keys, customer JSON,
    # nested sites, backups and screenshots must stay outside the preview).
    with ZipFile(ROOT / 'public_html1.zip') as z:
        read = lambda name: z.read('public_html/' + name)
        api = sub_once(r"\$SECRET\s*=\s*'[^']*';", "$SECRET = '" + KEY + "';", read('api.php').decode())
        # Replace only the outbound HTTP transport in this isolated demo. The
        # private fixture file below exists solely inside the volatile WASM FS.
        api = replace_section(view_api(api), 'function pv_view_get($path, $token) {', 'function pv_view_issue($response)', '''function pv_view_get($path, $token) {
  $routes = json_decode(file_get_contents(__DIR__ . '/.demo-carrier.json'), true);
  $r = $routes[$path] ?? array(404, null);
  return array($r[0], json_encode($r[1]), $r[2] ?? '');
}
''')
        assets = {name:read(name) for name in [
            'manifest.json','pv-icon-180.png','pv-icon-192.png','pv-icon-512.png',
            'pv-dark-pages.css','pv-dark-pages-sync.js','zxing-cpp-reader.min.js','zxing_reader.wasm'
        ]}
        for name in ['performance.html','retours.html','quick.html']:
            assets[name] = sub_once(r"\bTOKEN\s*=\s*'[\da-f]+'", "TOKEN='" + KEY + "'", read(name).decode()).encode()
        assets['pv-cache-guard.js'] = js('pv-cache-guard.js').encode()
        assets['index.html'] = preview_index(read('index.html').decode()).encode()
    print(json.dumps({'api':api, 'assets':{name:base64.b64encode(data).decode('ascii') for name,data in assets.items()}}))


if __name__ == '__main__':
    main()
