"""Minimal reader for Valve's KV3 text files (abilities.vdata etc.). Returns nested dicts and lists."""
import re

TOKEN = re.compile(r'''
    \s*(?:
      (?P<comment>//[^\n]*|/\*.*?\*/) |
      (?P<str>"(?:[^"\\]|\\.)*") |
      (?P<special>[{}\[\],=]) |
      (?P<word>[^\s{}\[\],="]+)
    )''', re.X | re.S)


def tokens(text):
    pos = 0
    n = len(text)
    while pos < n:
        m = TOKEN.match(text, pos)
        if not m:
            break
        pos = m.end()
        if m.lastgroup == 'comment':
            continue
        yield m.lastgroup, m.group(m.lastgroup)


def parse(text):
    text = re.sub(r'<!--.*?-->', '', text, count=1, flags=re.S)
    it = iter(tokens(text))
    stack_tokens = list(it)
    i = 0

    def value(i):
        kind, tok = stack_tokens[i]
        # prefixed values: resource_name:"x", panorama:"x", subclass:{...}, soundevent:"x"
        if kind == 'word' and tok.endswith(':') and i + 1 < len(stack_tokens):
            if tok == 'subclass:':
                return value(i + 1)
            return value(i + 1)
        if kind == 'special' and tok == '{':
            d = {}
            i += 1
            while not (stack_tokens[i][0] == 'special' and stack_tokens[i][1] == '}'):
                k = stack_tokens[i][1].strip('"')
                assert stack_tokens[i + 1] == ('special', '='), (k, stack_tokens[i + 1])
                d[k], i = value(i + 2)
                if i < len(stack_tokens) and stack_tokens[i] == ('special', ','):
                    i += 1
            return d, i + 1
        if kind == 'special' and tok == '[':
            a = []
            i += 1
            while not (stack_tokens[i][0] == 'special' and stack_tokens[i][1] == ']'):
                v, i = value(i)
                a.append(v)
                if stack_tokens[i] == ('special', ','):
                    i += 1
            return a, i + 1
        if kind == 'str':
            return bytes(tok[1:-1], 'utf-8').decode('unicode_escape') if '\\' in tok else tok[1:-1], i + 1
        if tok in ('true', 'false'):
            return tok == 'true', i + 1
        if tok == 'null':
            return None, i + 1
        try:
            return (float(tok) if any(c in tok for c in '.eE') else int(tok)), i + 1
        except ValueError:
            return tok, i + 1

    root, _ = value(0)
    return root
