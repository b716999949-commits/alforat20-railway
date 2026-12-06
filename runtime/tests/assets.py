from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit, unquote
root=Path(__file__).resolve().parents[1]/'public'
errors=[]
class Check(HTMLParser):
    def handle_starttag(self, tag, attributes):
        attrs=dict(attributes)
        if tag=='script' and not attrs.get('src'): errors.append(f'{self.file}: inline script incompatible with CSP')
        if any(k.startswith('on') for k in attrs): errors.append(f'{self.file}: inline event handler')
        for key in ('src','href'):
            url=attrs.get(key,'')
            path=unquote(urlsplit(url).path)
            if path.startswith('/static/') and not (root/path.lstrip('/')).is_file(): errors.append(f'{self.file}: missing {path}')
for file in root.rglob('*.html'):
    parser=Check();parser.file=file.name;parser.feed(file.read_text())
assert not errors, '\n'.join(errors)
print('All HTML pages: local assets present; no inline scripts or event handlers.')
