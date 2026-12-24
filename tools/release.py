"""Stamps one version number on every page and script, so browsers never mix old and new files.

    python tools/release.py 7
"""
import glob, os, re, sys

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
v = sys.argv[1]
for p in glob.glob('shared/*.js') + glob.glob('*/app.js') + ['neon/shapes.js']:
    s = open(p).read()
    open(p, 'w').write(re.sub(r"\.js\?v=\w+'", f".js?v={v}'", s))
for p in ['index.html'] + glob.glob('*/index.html'):
    s = open(p).read()
    s = re.sub(r'\?v=\w+"', f'?v={v}"', s)
    open(p, 'w').write(re.sub(r'data-version="\w+"', f'data-version="{v}"', s))
open('version.txt', 'w').write(v + '\n')
