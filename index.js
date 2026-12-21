'use strict'
// ◢◤ RENOX SUITE v2 ◥◣ — single file
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const crypto = require('crypto')
const vm = require('node:vm')
const TelegramBot = require('node-telegram-bot-api')
const obfuscator = require('javascript-obfuscator')
const { js: beautify } = require('js-beautify')

// ═══════════════════ CONFIG ═══════════════════
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;

if (!BOT_TOKEN) {
    console.error('Telegram token missing!');
    process.exit(1);
} '9110456820:AAEo_R7oUXiDJdZhOy1CusAiUPoxJQXsGUM'
const ADMIN_ID = 5766331781
const EXTRA_ADMINS = []                       // add more admin ids here
const ADMIN_USERNAME = 'MR_WHIZZY_RED'
const BOT_OWNER = 'MR_WHIZZY_RED'
const BOT_LINK = 'http://t.me/MR_RED_ENCRYPTION_BOT'   // used for referral links
const REQUIRED_CHANNELS = ['@MR_WHIZZY_RED', '@MR_WHIZZY_REDX']
const REWARDS = { obf: 5, deob: 3, code: 2, text: 1 }
const REFERRAL_BONUS = 1
const MAX_BYTES = 2 * 1024 * 1024

const DATA_DIR = path.join(__dirname, 'data')
const DB_FILE = path.join(DATA_DIR, 'db.json')
fs.mkdirSync(DATA_DIR, { recursive: true })

// ═══════════════════ DB ═══════════════════
let db = { users: {}, stats: { obf: 0, deob: 0, code: 0, text: 0, refs: 0, started: Date.now() }, admins: [...EXTRA_ADMINS] }
try { const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); db = { ...db, ...raw, stats: { ...db.stats, ...(raw.stats || {}) } } } catch {}
const save = () => { try { fs.writeFileSync(DB_FILE, JSON.stringify(db)) } catch {} }
const isAdmin = (id) => id === ADMIN_ID || db.admins.includes(id)
const user = (id) => { const k = String(id); if (!db.users[k]) db.users[k] = { points: 0, refs: 0, refBy: null, banned: false, joined: Date.now(), name: '' }; return db.users[k] }
const addPoints = (id, n) => { const u = user(id); u.points = Math.max(0, u.points + n); save(); return u.points }

// ═══════════════════ FONTS / UI ═══════════════════
const FONTS = { bold: { u: 0x1d5d4, l: 0x1d5ee, d: 0x1d7ec }, mono: { u: 0x1d670, l: 0x1d68a, d: 0x1d7f6 }, ital: { u: 0x1d608, l: 0x1d622, d: 0 } }
function font(str, kind) {
  const f = FONTS[kind]; if (!f) return str
  let out = ''
  for (const ch of str) {
    const c = ch.codePointAt(0)
    if (c >= 65 && c <= 90) out += String.fromCodePoint(f.u + c - 65)
    else if (c >= 97 && c <= 122) out += String.fromCodePoint(f.l + c - 97)
    else if (f.d && c >= 48 && c <= 57) out += String.fromCodePoint(f.d + c - 48)
    else out += ch
  }
  return out
}
const B = (s) => font(s, 'bold')
const M = (s) => font(s, 'mono')
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const bar = (v, max = 100, n = 10) => {
  const f = Math.round(Math.min(1, v / Math.max(1, max)) * n)
  return '▰'.repeat(f) + '▱'.repeat(n - f)
}
const SPIN = ['◐', '◓', '◑', '◒']
async function spin(bot, chatId, msgId, label) {
  let on = true, i = 0
  const loop = (async () => {
    while (on) {
      try { await bot.editMessageText(`${SPIN[i++ % 4]} ${label}`, { chat_id: chatId, message_id: msgId, parse_mode: 'HTML' }) } catch {}
      await sleep(400)
    }
  })()
  return async () => { on = false; try { await loop } catch {} }
}
const RULE = '─'.repeat(18)
const LINE = '⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁'

// ═══════════════════ HELPERS ═══════════════════
const xorBuf = (buf, key) => { const o = Buffer.alloc(buf.length); for (let i = 0; i < buf.length; i++) o[i] = buf[i] ^ key[i % key.length]; return o }
const firstQuoted = (t) => { const m = /["']([^"'\n]*)["']/.exec(t); if (!m) throw new Error('payload not found'); return m[1] }
const headerKey = (t) => { const m = /#\s*KEY:\s*([0-9a-fA-F]+)/.exec(t); if (!m) throw new Error('key not found'); return Buffer.from(m[1], 'hex') }

// ═══════════════════ CODE CODECS ═══════════════════
// ---- Python ----
const pyB64 = {
  enc: c => `# RENOX-B64\nimport base64\nexec(base64.b64decode("${Buffer.from(c, 'utf8').toString('base64')}").decode("utf-8"))\n`,
  dec: t => Buffer.from(firstQuoted(t), 'base64').toString('utf8')
}
const pyHexZ = {
  enc: c => `# RENOX-HEXZ\nimport base64,zlib,binascii\nexec(zlib.decompress(binascii.unhexlify("${zlib.deflateSync(Buffer.from(c, 'utf8')).toString('hex')}")).decode("utf-8"))\n`,
  dec: t => zlib.inflateSync(Buffer.from(firstQuoted(t), 'hex')).toString('utf8')
}
const pyRenox = {
  enc: c => `# RENOX-V3\nimport base64,zlib,binascii\n_p = '${Buffer.from(zlib.deflateSync(Buffer.from(c, 'utf8')).toString('base64'), 'utf8').toString('hex').split('').reverse().join('')}'[::-1]\nexec(zlib.decompress(base64.b64decode(binascii.unhexlify(_p))).decode("utf-8"))\n`,
  dec: t => {
    const hex = firstQuoted(t).replace(/\s+/g, '')
    const b64 = Buffer.from(hex.split('').reverse().join(''), 'hex').toString('utf8')
    return zlib.inflateSync(Buffer.from(b64, 'base64')).toString('utf8')
  }
}
const pyXor = {
  enc: c => { const k = crypto.randomBytes(8); const p = xorBuf(Buffer.from(c, 'utf8'), k).toString('base64'); return `# RENOX-XOR\n# KEY: ${k.toString('hex')}\nimport base64\nexec(base64.b64decode("${p}").decode("utf-8"))\n` },
  dec: t => xorBuf(Buffer.from(firstQuoted(t), 'base64'), headerKey(t)).toString('utf8')
}
const pyGz = {
  enc: c => `# RENOX-GZ\nimport base64,zlib\nexec(zlib.decompress(base64.b64decode("${zlib.gzipSync(Buffer.from(c, 'utf8')).toString('base64')}"), 16+zlib.MAX_WBITS).decode("utf-8"))\n`,
  dec: t => zlib.gunzipSync(Buffer.from(firstQuoted(t), 'base64')).toString('utf8')
}
const pyChr = {
  enc: c => `# RENOX-CHR\nimport base64\nexec("".join(map(chr,[${[...Buffer.from(c, 'utf8')].join(',')}])))\n`,
  dec: t => { const m = /\[([\d,\s]*)\]/.exec(t); if (!m) throw new Error('payload not found'); return Buffer.from(m[1].split(',').filter(Boolean).map(Number)).toString('utf8') }
}
const pyRev = {
  enc: c => { const r = Buffer.from(c, 'utf8').toString('base64').split('').reverse().join(''); return `# RENOX-REV\nimport base64\nexec(base64.b64decode("${r}"[::-1]).decode("utf-8"))\n` },
  dec: t => Buffer.from(firstQuoted(t).split('').reverse().join(''), 'base64').toString('utf8')
}

// ---- JavaScript ----
const jsB64 = {
  enc: c => `// RENOX-JSB64\neval(Buffer.from("${Buffer.from(c, 'utf8').toString('base64')}","base64").toString("utf8"))\n`,
  dec: t => Buffer.from(firstQuoted(t), 'base64').toString('utf8')
}
const jsFunc = {
  enc: c => `// RENOX-JSFUNC\nnew Function(Buffer.from("${Buffer.from(c, 'utf8').toString('base64')}","base64").toString("utf8"))()\n`,
  dec: t => Buffer.from(firstQuoted(t), 'base64').toString('utf8')
}
const jsHex = {
  enc: c => `// RENOX-JSHEX\neval(Buffer.from("${Buffer.from(c, 'utf8').toString('hex')}","hex").toString("utf8"))\n`,
  dec: t => Buffer.from(firstQuoted(t), 'hex').toString('utf8')
}
const jsGz = {
  enc: c => `// RENOX-JSGZ\neval(require("zlib").gunzipSync(Buffer.from("${zlib.gzipSync(Buffer.from(c, 'utf8')).toString('base64')}","base64")).toString("utf8"))\n`,
  dec: t => zlib.gunzipSync(Buffer.from(firstQuoted(t), 'base64')).toString('utf8')
}
const jsXor = {
  enc: c => { const k = crypto.randomBytes(8); return `// RENOX-JSXOR\n// KEY: ${k.toString('hex')}\neval(Buffer.from("${xorBuf(Buffer.from(c, 'utf8'), k).toString('base64')}","base64").map((b,i)=>b^Buffer.from("${k.toString('hex')}","hex")[i%8]).toString())\n` },
  dec: t => xorBuf(Buffer.from(firstQuoted(t), 'base64'), headerKey(t)).toString('utf8')
}
const jsCodes = {
  enc: c => `// RENOX-JSCHR\neval(String.fromCharCode(${[...Buffer.from(c, 'utf8')].join(',')}))\n`,
  dec: t => { const m = /fromCharCode\(([\d,\s]*)\)/.exec(t); if (!m) throw new Error('payload not found'); return Buffer.from(m[1].split(',').filter(Boolean).map(Number)).toString('utf8') }
}
const jsAtob = {
  enc: c => `// RENOX-JSATOB\neval(atob("${Buffer.from(c, 'utf8').toString('base64')}"))\n`,
  dec: t => Buffer.from(firstQuoted(t), 'base64').toString('utf8')
}

// ═══════════════════ TEXT CODECS ═══════════════════
const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.' }
const MORSE_R = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]))
const ATA = 'abcdefghijklmnopqrstuvwxyz'
const atbash = (s) => s.replace(/[a-z]/gi, (c) => { const l = c === c.toLowerCase(); const i = ATA.indexOf(c.toLowerCase()); return l ? ATA[25 - i] : ATA[25 - i].toUpperCase() })
const rot13 = (s) => s.replace(/[a-z]/gi, (c) => { const base = c <= 'Z' ? 65 : 97; return String.fromCharCode((c.charCodeAt(0) - base + 13) % 26 + base) })

const TXT = {
  b64: { enc: s => Buffer.from(s, 'utf8').toString('base64'), dec: s => Buffer.from(s.replace(/\s+/g, ''), 'base64').toString('utf8') },
  hex: { enc: s => Buffer.from(s, 'utf8').toString('hex'), dec: s => Buffer.from(s.replace(/\s+/g, ''), 'hex').toString('utf8') },
  bin: { enc: s => [...Buffer.from(s, 'utf8')].map(b => b.toString(2).padStart(8, '0')).join(' '), dec: s => Buffer.from(s.trim().split(/\s+/).map(b => parseInt(b, 2))).toString('utf8') },
  dec: { enc: s => [...Buffer.from(s, 'utf8')].join(' '), dec: s => Buffer.from(s.trim().split(/\s+/).map(Number)).toString('utf8') },
  rot13: { enc: rot13, dec: rot13 },
  atbash: { enc: atbash, dec: atbash },
  rev: { enc: s => [...s].reverse().join(''), dec: s => [...s].reverse().join('') },
  url: { enc: s => encodeURIComponent(s), dec: s => decodeURIComponent(s) },
  morse: { enc: s => s.toUpperCase().split('').map(c => MORSE[c] || (c === ' ' ? '/' : '')).join(' ').replace(/\s+/g, ' ').trim(), dec: s => s.trim().split(/\s+/).map(t => (t === '/' ? ' ' : (MORSE_R[t] || ''))).join('') },
  gz: { enc: s => zlib.gzipSync(Buffer.from(s, 'utf8')).toString('base64'), dec: s => zlib.gunzipSync(Buffer.from(s.replace(/\s+/g, ''), 'base64')).toString('utf8') },
  aes: {
    enc: s => { const k = crypto.randomBytes(32), iv = crypto.randomBytes(12); const ci = crypto.createCipheriv('aes-256-gcm', k, iv); const ct = Buffer.concat([ci.update(Buffer.from(s, 'utf8')), ci.final()]); return `# RENOX-AES\n# KEY: ${k.toString('hex')}\n# IV: ${iv.toString('hex')}\n${Buffer.concat([ci.getAuthTag(), ct]).toString('base64')}` },
    dec: s => { const k = headerKey(s); const iv = Buffer.from(/# IV: ([0-9a-f]+)/.exec(s)[1], 'hex'); const raw = Buffer.from(s.split('\n').pop().replace(/\s+/g, ''), 'base64'); const d = crypto.createDecipheriv('aes-256-gcm', k, iv); d.setAuthTag(raw.subarray(0, 16)); return Buffer.concat([d.update(raw.subarray(16)), d.final()]).toString('utf8') }
  }
}

// ═══════════════════ REGISTRY ═══════════════════
const CODECS = {
  py_b64: { label: 'Base64 Loader', emoji: '🧬', lang: 'py', group: 'code', ext: 'py', ...pyB64 },
  py_hexz: { label: 'Hex + Zlib', emoji: '🧪', lang: 'py', group: 'code', ext: 'py', ...pyHexZ },
  py_v3: { label: 'Renox V3', emoji: '🔐', lang: 'py', group: 'code', ext: 'py', ...pyRenox },
  py_xor: { label: 'XOR Keyed', emoji: '🗝', lang: 'py', group: 'code', ext: 'py', ...pyXor },
  py_gz: { label: 'Gzip Loader', emoji: '📦', lang: 'py', group: 'code', ext: 'py', ...pyGz },
  py_chr: { label: 'Char Codes', emoji: '🔢', lang: 'py', group: 'code', ext: 'py', ...pyChr },
  py_rev: { label: 'Reversed B64', emoji: '🪞', lang: 'py', group: 'code', ext: 'py', ...pyRev },
  js_b64: { label: 'Eval Base64', emoji: '🧬', lang: 'js', group: 'code', ext: 'js', ...jsB64 },
  js_func: { label: 'Function Ctor', emoji: '⚙️', lang: 'js', group: 'code', ext: 'js', ...jsFunc },
  js_hex: { label: 'Hex Eval', emoji: '🧪', lang: 'js', group: 'code', ext: 'js', ...jsHex },
  js_gz: { label: 'Gzip Eval', emoji: '📦', lang: 'js', group: 'code', ext: 'js', ...jsGz },
  js_xor: { label: 'XOR Eval', emoji: '🗝', lang: 'js', group: 'code', ext: 'js', ...jsXor },
  js_codes: { label: 'CharCodes Eval', emoji: '🔢', lang: 'js', group: 'code', ext: 'js', ...jsCodes },
  js_atob: { label: 'Atob Eval', emoji: '🌐', lang: 'js', group: 'code', ext: 'js', ...jsAtob },
      // ---- Special tools ----
  py_dec: {
    label: 'Python Auto Decoder',
    emoji: '🔓',
    lang: 'py',
    group: 'code',
    ext: 'py'
  },

  js_obf: {
    label: 'JavaScript Obfuscator',
    emoji: '🔒',
    lang: 'js',
    group: 'code',
    ext: 'js'
  },

  js_deob: {
    label: 'JavaScript Deobfuscator',
    emoji: '🔓',
    lang: 'js',
    group: 'code',
    ext: 'js'
  },

  js_dec: {
    label: 'JavaScript Auto Decoder',
    emoji: '🔓',
    lang: 'js',
    group: 'code',
    ext: 'js'
  },
  t_b64: { label: 'Base64', emoji: '🧬', group: 'text', ext: 'txt', ...TXT.b64 },
  t_hex: { label: 'Hex', emoji: '🧪', group: 'text', ext: 'txt', ...TXT.hex },
  t_bin: { label: 'Binary', emoji: '💠', group: 'text', ext: 'txt', ...TXT.bin },
  t_dec: { label: 'Decimal', emoji: '🔢', group: 'text', ext: 'txt', ...TXT.dec },
  t_rot: { label: 'ROT13', emoji: '🔄', group: 'text', ext: 'txt', ...TXT.rot13 },
  t_atb: { label: 'Atbash', emoji: '🔀', group: 'text', ext: 'txt', ...TXT.atbash },
  t_rev: { label: 'Reverse', emoji: '🪞', group: 'text', ext: 'txt', ...TXT.rev },
  t_url: { label: 'URL Encode', emoji: '🔗', group: 'text', ext: 'txt', ...TXT.url },
  t_morse: { label: 'Morse', emoji: '📡', group: 'text', ext: 'txt', ...TXT.morse },
  t_gz: { label: 'Gzip + B64', emoji: '📦', group: 'text', ext: 'txt', ...TXT.gz },
  t_aes: { label: 'AES-256-GCM', emoji: '🛡', group: 'text', ext: 'txt', ...TXT.aes },
}

const HEADERS = Object.fromEntries(Object.entries(CODECS).filter(([, c]) => c.group === 'code').map(([id, c]) => [`RENOX-${id.split('_')[1].toUpperCase().replace('V3', 'V3')}`, id]))
function sniff(text) {
  const m = /^\s*(?:#|\/\/)\s*(RENOX-[A-Z0-9]+)/.exec(text)

  if (!m) return null

  const headers = {
    'RENOX-B64': 'py_b64',
    'RENOX-HEXZ': 'py_hexz',
    'RENOX-V3': 'py_v3',
    'RENOX-XOR': 'py_xor',
    'RENOX-GZ': 'py_gz',
    'RENOX-CHR': 'py_chr',
    'RENOX-REV': 'py_rev',

    'RENOX-JSB64': 'js_b64',
    'RENOX-JSFUNC': 'js_func',
    'RENOX-JSHEX': 'js_hex',
    'RENOX-JSGZ': 'js_gz',
    'RENOX-JSXOR': 'js_xor',
    'RENOX-JSCHR': 'js_codes',
    'RENOX-JSATOB': 'js_atob',

    'RENOX-AES': 't_aes'
  }

  return headers[m[1]] || null
}

// ═══════════════════ OBUSCATOR ═══════════════════
const OBF_OPTS = {
  compact: true, controlFlowFlattening: true, controlFlowFlatteningThreshold: 0.75,
  deadCodeInjection: false, debugProtection: false, disableConsoleOutput: false,
  identifierNamesGenerator: 'hexadecimal', renameGlobals: false, selfDefending: false,
  stringArray: true, stringArrayEncoding: ['base64'], stringArrayThreshold: 0.75, unicodeEscapeSequence: false,
}

// ---- deobfuscator ----
function splitStrings(code) {
  const parts = []; let cur = ''; let i = 0
  const push = (type, text) => { if (text) parts.push({ type, text }) }
  while (i < code.length) {
    const ch = code[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      push('code', cur); cur = ''; const q = ch; let s = ch; i++
      while (i < code.length) {
        const c = code[i]; s += c
        if (c === '\\') { if (i + 1 < code.length) { s += code[i + 1]; i += 2 } else i++ }
        else if (c === q) { i++; break }
        else if (q === '`' && c === '$' && code[i + 1] === '{') {
          s += '{'; i++; let d = 1
          while (i < code.length && d > 0) { const x = code[i]; s += x; if (x === '{') d++; else if (x === '}') d--; i++ }
        } else i++
      }
      push('str', s)
    } else if (ch === '/' && code[i + 1] === '/') {
      cur += ch; i++
      while (i < code.length && code[i] !== '\n') { cur += code[i]; i++ }
    } else if (ch === '/' && code[i + 1] === '*') {
      cur += ch; i++
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) { cur += code[i]; i++ }
      if (i < code.length) { cur += '*/'; i += 2 }
    } else { cur += ch; i++ }
  }
  push('code', cur); return parts
}
function decodeEscapes(str) {
  const q = str[0]; const body = str.slice(1, -1)
  if (!/\\(x|u)[0-9a-fA-F]/.test(body)) return str
  let out = ''
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\\' && (body[i + 1] === 'x' || body[i + 1] === 'u')) {
      const len = body[i + 1] === 'x' ? 2 : 4; const hex = body.slice(i + 2, i + 2 + len)
      if (hex.length === len && /^[0-9a-fA-F]+$/.test(hex)) { out += String.fromCharCode(parseInt(hex, 16)); i += 1 + len; continue }
    }
    out += body[i]
  }
  out = out.replace(/\\/g, '\\\\').replace(new RegExp('\\' + q, 'g'), '\\' + q)
  return q + out + q
}
function delimited(code, idx) {
  const pairs = { '{': '}', '[': ']', '(': ')' }; const open = code[idx]; const close = pairs[open]
  if (!close) return null
  let d = 0
  for (let i = idx; i < code.length; i++) {
    const c = code[i]
    if (c === "'" || c === '"' || c === '`') { const q = c; i++; while (i < code.length && code[i] !== q) { if (code[i] === '\\') i++; i++ } }
    else if (c === open) d++
    else if (c === close) { d--; if (!d) return code.slice(idx, i + 1) }
  }
  return null
}
function topLevel(code) {
  const out = []; const d = { p: 0, b: 0, s: 0 }; let cur = ''; let i = 0
  while (i < code.length) {
    const ch = code[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch; cur += ch; i++
      while (i < code.length) { cur += code[i]; if (code[i] === '\\') { if (i + 1 < code.length) { cur += code[i + 1]; i += 2 } else i++ } else if (code[i] === q) { i++; break } else i++ }
      continue
    }
    if (ch === '(') d.p++; else if (ch === ')') d.p--
    else if (ch === '{') d.b++; else if (ch === '}') d.b--
    else if (ch === '[') d.s++; else if (ch === ']') d.s--
    cur += ch; i++
    if (!d.p && !d.b && !d.s) {
      if (ch === ';') { if (cur.trim()) out.push(cur.trim()); cur = '' }
      else if (ch === '}' && /^\s*function\b/.test(cur)) { if (cur.trim()) out.push(cur.trim()); cur = '' }
    }
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}
function hasArray(code) {
  const re = /(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*\[/g; let m
  while ((m = re.exec(code))) {
    const src = delimited(code, code.indexOf('[', m.index)); if (!src) continue
    try { const v = eval(src); if (Array.isArray(v) && v.length && v.every(x => typeof x === 'string')) return true } catch {}
  }
  return false
}
function resolveArray(code) {
  if (!hasArray(code)) return { code, resolved: 0 }
  const stmts = topLevel(code)
  const pre = stmts.filter(s => /^\s*function\b/.test(s) || /^\s*\(function\b/.test(s) || /^\s*(?:var|let|const)\s+[A-Za-z_$][\w$]*\s*=\s*(?:function\b|\[)/.test(s))
  if (!pre.length) return { code, resolved: 0 }
  const isIife = s => /^\s*\(function\b/.test(s)
  const ordered = [...pre.filter(s => !isIife(s)), ...pre.filter(isIife)]
  const names = []
  for (const s of ordered) {
    let m = /^\s*function\s+([A-Za-z_$][\w$]*)/.exec(s); if (m) names.push(m[1])
    m = /^\s*(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*function\b/.exec(s); if (m) names.push(m[1])
  }
  if (!names.length) return { code, resolved: 0 }
  let box
  try {
    const ctx = vm.createContext({ console, decodeURIComponent, parseInt, parseFloat, String, Number, Math, JSON, Array, Object, Boolean, RegExp, Error })
    box = vm.runInNewContext(ordered.join('\n') + '\nthis.__o={' + [...new Set(names)].join(',') + '};', ctx, { timeout: 5000 }) || ctx.__o
  } catch { return { code, resolved: 0 } }
  for (const re of [/(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*[,;]/g, /(?:^|[;,{]\s*)([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*[,;]/g]) {
    let m
    while ((m = re.exec(code))) if (typeof box[m[2]] === 'function' && !box[m[1]]) box[m[1]] = box[m[2]]
  }
  const rot = stmts.find(s => /^\s*\(function\b/.test(s) && /while/.test(s) && /shift/.test(s))
  const PH = '/*__ROT__*/'
  let work = rot ? code.replace(rot, PH) : code
  const parts = splitStrings(work); const spans = []; let off = 0
  for (const p of parts) { if (p.type === 'str') spans.push([off, off + p.text.length]); off += p.text.length }
  const inStr = (pos) => spans.some(([a, b]) => pos >= a && pos < b)
  let resolved = 0
  const call = /\b([A-Za-z_$][\w$]*)\s*\(\s*(0x[0-9a-fA-F]+|\d+)\s*(?:,\s*(0x[0-9a-fA-F]+|\d+|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*)?\)/g
  const out = work.replace(call, (whole, name, a1, a2, pos) => {
    if (inStr(pos) || !/^_0x[a-fA-F0-9]{3,}$/.test(name)) return whole
    const fn = box[name]; if (typeof fn !== 'function') return whole
    try {
      let second
      if (a2 === undefined) second = undefined
      else if (/^0x|^\d+$/.test(a2)) second = Number(a2)
      else second = JSON.parse(a2.replace(/^'|'$/g, '"').replace(/\\'/g, "'"))
      const v = second === undefined ? fn(Number(a1)) : fn(Number(a1), second)
      if (typeof v === 'string') { resolved++; return JSON.stringify(v) }
    } catch {}
    return whole
  })
  return { code: rot ? out.replace(PH, rot) : out, resolved }
}
function renameHex(code) {
  const map = new Map(); let n = 0
  return splitStrings(code).map(p => p.type !== 'code' ? p.text : p.text.replace(/\b_0x[a-fA-F0-9]{3,}\b/g, k => {
    if (!map.has(k)) map.set(k, 'v' + (++n)); return map.get(k)
  })).join('')
}
function deobfuscate(code) {
  if (!code.trim()) throw new Error('no code')
  let out = beautify(code, { indent_size: 2, max_preserve_newlines: 2 }); let total = 0
  for (let i = 0; i < 3; i++) {
    const r = resolveArray(out); total += r.resolved; out = r.code
    if (!r.resolved) break
    out = beautify(out, { indent_size: 2, max_preserve_newlines: 2 })
  }
  out = splitStrings(renameHex(out)).map(p => p.type === 'str' ? decodeEscapes(p.text) : p.text).join('')
  return { code: beautify(out, { indent_size: 2, max_preserve_newlines: 2 }), resolved: total }
}

// ═══════════════════ APPLY ═══════════════════
function applyCodec(id, input, fileName) {
  const c = CODECS[id]
  if (!c) throw new Error('unknown codec')
  let out, ext = c.ext || 'txt', note = ''
  if (id === 'js_obf') { out = obfuscator.obfuscate(input, OBF_OPTS).getObfuscatedCode(); ext = 'js' }
  else if (id === 'js_deob') { const r = deobfuscate(input); out = r.code; ext = 'js'; note = r.resolved ? `resolved ${r.resolved} hidden strings` : 'no string array, beautified only' }
  else if (id === 'py_dec' || id === 'js_dec') {
    const hit = sniff(input)
    if (!hit) throw new Error('no RENOX header found')
    out = CODECS[hit].dec(input); ext = CODECS[hit].lang || 'txt'; note = `auto-detected ${CODECS[hit].label}`
  } else out = c.enc(input)
  const base = path.basename(fileName || 'file').replace(/\.[^.]*$/, '') || 'file'
  const suffix = id.startsWith('t_') ? id.slice(2) : id.replace('_', '-')
  return { out, name: `${base}.${suffix}.${ext}`, type: ext === 'py' ? 'text/x-python' : ext === 'js' ? 'text/javascript' : 'text/plain', note }
}
const rewardFor = (id) => id === 'js_obf' ? REWARDS.obf : id === 'js_deob' ? REWARDS.deob : id.startsWith('t_') ? REWARDS.text : REWARDS.code

// ═══════════════════ UI TEXT ═══════════════════
const T = {
  brand: `◢◤ ${B('RENOX')} ${B('SUITE')} ◥◣`,
  menu: () => `${'◢◤'} ${B('RENOX SUITE')} ${'◥◣'}\n${M('payload forge // v2')}\n${RULE}\n\n🐍 ${B('Python')} — 7 encryptors + auto decode\n🟨 ${B('JavaScript')} — obfuscator + 7 encryptors\n🔤 ${B('Text')} — 11 ciphers incl. AES-256\n\n${RULE}\n${M('obfuscate = +5 pts  •  invite = +1 pt')}`,
  py: () => `🐍 ${B('PYTHON SUITE')}\n${RULE}\nPick an encryptor. Output stays a runnable .py file.\n\nTap, then send a .py file.`,
  js: () => `🟨 ${B('JAVASCRIPT SUITE')}\n${RULE}\nObfuscator plus eval loaders. Send code or a .js file.\n\n${M('obfuscate pays +5 points')}`,
  txt: () => `🔤 ${B('TEXT CIPHERS')}\n${RULE}\nSend any text, get the transformed result.`,
}
const kb = (rows) => ({ reply_markup: { inline_keyboard: rows } })
const backRow = [{ text: '⬅️ Back', callback_data: 'menu' }]

function menuKb(uid) {
  const rows = [
    [{ text: '🐍 Python Suite', callback_data: 'm:py' }, { text: '🟨 JavaScript', callback_data: 'm:js' }],
    [{ text: '🔤 Text Ciphers', callback_data: 'm:txt' }, { text: '👤 Profile', callback_data: 'm:me' }],
    [{ text: '🎁 Refer & Earn', callback_data: 'm:ref' }, { text: '🏆 Leaderboard', callback_data: 'm:top' }],
    [{ text: '📊 Stats', callback_data: 'm:stat' }, { text: '📢 Support', callback_data: 'm:sup' }],
  ]
  if (isAdmin(uid)) rows.push([{ text: '🛡 Admin Panel', callback_data: 'adm' }])
  return kb(rows)
}
function codecKb(prefix, ids) {
  const rows = []
  for (let i = 0; i < ids.length; i += 2) {
    rows.push(ids.slice(i, i + 2).map(id => ({ text: `${CODECS[id].emoji} ${CODECS[id].label}`, callback_data: 'c:' + id })))
  }
  return kb([...rows, backRow])
}

// ═══════════════════ BOT ═══════════════════
const bot = new TelegramBot(BOT_TOKEN, { polling: true })
const state = new Map()
const st = (id) => { if (!state.has(id)) state.set(id, {}); return state.get(id) }

async function missing(uid) {
  if (isAdmin(uid)) return []
  const out = []
  for (const ch of REQUIRED_CHANNELS) {
    try { const m = await bot.getChatMember(ch, uid); if (['left', 'kicked'].includes(m.status)) out.push(ch) } catch {}
  }
  return out
}
async function gate(chatId, uid) {
  const miss = await missing(uid)
  if (!miss.length) return true
  const rows = miss.map(ch => [{ text: `📣 Join ${ch}`, url: `https://t.me/${ch.slice(1)}` }])
  rows.push([{ text: '✅ Verify', callback_data: 'verify' }])
  await bot.sendMessage(chatId, `🔒 ${B('CHANNELS REQUIRED')}\n${RULE}\nJoin ${miss.length} channel${miss.length > 1 ? 's' : ''} to unlock the bot.`, { parse_mode: 'HTML', ...kb(rows) })
  return false
}

async function showMenu(chatId, uid, editId) {
  const u = user(uid)
  const text = T.menu() + `\n\n${M(bar(u.points, 100))} ${B(u.points + ' pts')}`
  if (editId) await bot.editMessageText(text, { chat_id: chatId, message_id: editId, parse_mode: 'HTML', ...menuKb(uid) }).catch(() => {})
  else await bot.sendMessage(chatId, text, { parse_mode: 'HTML', ...menuKb(uid) })
}

bot.onText(/\/start(?:\s+(.+))?/, async (msg, match) => {
  const uid = msg.from.id
  const fresh = !db.users[String(uid)]
  const u = user(uid); u.name = msg.from.first_name || ''
  const payload = (match[1] || '').trim()
  if (fresh && payload.startsWith('ref_')) {
    const rid = payload.slice(4)
    if (rid !== String(uid) && db.users[rid]) { u.refBy = rid; db.users[rid].refs++; addPoints(rid, REFERRAL_BONUS); db.stats.refs++; save() }
  }
  save()
  if (!(await gate(msg.chat.id, uid))) return
  await showMenu(msg.chat.id, uid)
})

bot.onText(/\/menu/, async (msg) => { if (await gate(msg.chat.id, msg.from.id)) showMenu(msg.chat.id, msg.from.id) })
bot.onText(/\/points/, async (msg) => {
  const u = user(msg.from.id)
  bot.sendMessage(msg.chat.id, `💰 ${B('BALANCE')}\n${RULE}\n${M(bar(u.points, 100))} ${B(u.points + ' pts')}\n👥 Invites: ${u.refs}`, { parse_mode: 'HTML', ...menuKb(msg.from.id) })
})
bot.onText(/\/refer/, async (msg) => sendRefer(msg.chat.id, msg.from.id))
bot.onText(/\/admin/, async (msg) => { if (isAdmin(msg.from.id)) adminPanel(msg.chat.id) })
bot.onText(/\/broadcast/, async (msg) => {
  if (!isAdmin(msg.from.id)) return
  const text = msg.text.replace(/^\/broadcast\s*/, '').trim()
  if (text) return broadcast(msg.chat.id, text)
  st(msg.chat.id).step = 'bc'
  bot.sendMessage(msg.chat.id, '📢 Send the broadcast text.')
})

async function sendRefer(chatId, uid) {
  const u = user(uid)
  const link = `${BOT_LINK}?start=ref_${uid}`
  await bot.sendMessage(chatId, `🎁 ${B('REFER & EARN')}\n${RULE}\n+${REFERRAL_BONUS} point per verified invite.\n\n${M(bar(u.refs, 25))} ${B(u.refs + ' invites')}\n\n🔗 ${B('Your link')}\n<code>${esc(link)}</code>\n\n${RULE}\n${M('points land instantly, no cap')}`, { parse_mode: 'HTML', ...kb([backRow]) })
}

// ---- admin panel ----
const ADMIN_ROWS = [
  [{ text: '📊 Live Stats', callback_data: 'adm:stat' }, { text: '👥 Users', callback_data: 'adm:users' }],
  [{ text: '🔎 Lookup', callback_data: 'adm:find' }, { text: '➕ Add Pts', callback_data: 'adm:add' }],
  [{ text: '➖ Remove Pts', callback_data: 'adm:rem' }, { text: '🎁 Transfer Pts', callback_data: 'adm:tr' }],
  [{ text: '🚫 Ban', callback_data: 'adm:ban' }, { text: '✅ Unban', callback_data: 'adm:unban' }],
  [{ text: '📢 Broadcast', callback_data: 'adm:bc' }, { text: '🏆 Top Refs', callback_data: 'adm:top' }],
  [{ text: '⬅️ Back', callback_data: 'menu' }],
]
function adminPanel(chatId) {
  bot.sendMessage(chatId, `🛡 ${B('ADMIN PANEL')}\n${RULE}\n${M('owner: @' + ADMIN_USERNAME)}`, { parse_mode: 'HTML', ...kb(ADMIN_ROWS) })
}
async function broadcast(chatId, text) {
  const ids = Object.keys(db.users)
  const note = await bot.sendMessage(chatId, `📢 broadcasting to ${ids.length}...`)
  let ok = 0
  for (const id of ids) { try { await bot.sendMessage(id, `📢 ${B('SYSTEM NOTICE')}\n${RULE}\n\n${esc(text)}`, { parse_mode: 'HTML' }); ok++ } catch {} }
  bot.editMessageText(`✅ delivered to ${ok}/${ids.length}`, { chat_id: chatId, message_id: note.message_id })
}

// ---- callbacks ----
bot.on('callback_query', async (q) => {
  const chatId = q.message.chat.id
  const uid = q.from.id
  const d = q.data || ''
  bot.answerCallbackQuery(q.id).catch(() => {})
  const u = user(uid)
  if (u.banned && !isAdmin(uid)) return bot.sendMessage(chatId, '🚫 You are banned.')

  if (d === 'verify') { if (await gate(chatId, uid)) showMenu(chatId, uid); return }
  if (d === 'menu') { st(chatId).step = null; return showMenu(chatId, uid, q.message.message_id) }
  if (d === 'm:py') return bot.editMessageText(T.py(), { chat_id: chatId, message_id: q.message.message_id, parse_mode: 'HTML', ...codecKb('py', ['py_b64', 'py_hexz', 'py_v3', 'py_xor', 'py_gz', 'py_chr', 'py_rev', 'py_dec']) }).catch(() => {})
  if (d === 'm:js') return bot.editMessageText(T.js(), { chat_id: chatId, message_id: q.message.message_id, parse_mode: 'HTML', ...codecKb('js', ['js_obf', 'js_deob', 'js_b64', 'js_func', 'js_hex', 'js_gz', 'js_xor', 'js_codes', 'js_atob', 'js_dec']) }).catch(() => {})
  if (d === 'm:txt') return bot.editMessageText(T.txt(), { chat_id: chatId, message_id: q.message.message_id, parse_mode: 'HTML', ...codecKb('t', ['t_b64', 't_hex', 't_bin', 't_dec', 't_rot', 't_atb', 't_rev', 't_url', 't_morse', 't_gz', 't_aes']) }).catch(() => {})
  if (d === 'm:me') {
    const rank = Object.values(db.users).filter(x => x.points > u.points).length + 1
    return bot.sendMessage(chatId, `👤 ${B('PROFILE')}\n${RULE}\n🆔 <code>${uid}</code>\n💰 ${B(u.points + ' pts')}\n📈 Rank #${rank}\n👥 Invites: ${u.refs}\n📅 Joined: ${new Date(u.joined).toISOString().slice(0, 10)}\n\n${M(bar(u.points, 100))}`, { parse_mode: 'HTML', ...kb([backRow]) })
  }
  if (d === 'm:ref') return sendRefer(chatId, uid)
  if (d === 'm:top') return leaderboard(chatId)
  if (d === 'm:stat') {
    const s = db.stats
    return bot.sendMessage(chatId, `📊 ${B('BOT STATS')}\n${RULE}\n👥 Users: ${Object.keys(db.users).length}\n🔥 Obfuscated: ${s.obf}\n🔓 Deobfuscated: ${s.deob}\n🧬 Encoded/Decoded: ${s.code}\n🔤 Ciphers: ${s.text}\n🎁 Referrals: ${s.refs}\n\n⏱ Uptime: ${Math.floor((Date.now() - s.started) / 60000)} min`, { parse_mode: 'HTML', ...kb([backRow]) })
  }
  if (d === 'm:sup') return bot.sendMessage(chatId, `📢 ${B('SUPPORT')}\n${RULE}\nOwner: ${BOT_OWNER}\nAdmin: @${ADMIN_USERNAME}`, { parse_mode: 'HTML', ...kb([backRow]) })

  // codec select
  if (d.startsWith('c:')) {
    const id = d.slice(2); const c = CODECS[id]
    if (!c) return
    st(chatId).step = 'codec'; st(chatId).codec = id
    const want = c.group === 'text' ? 'text' : c.lang === 'py' ? 'a .py file' : 'code or a .js file'
    return bot.sendMessage(chatId, `${c.emoji} ${B(c.label)} ready.\nSend ${want} now.\n\n${M('+ ' + rewardFor(id) + ' pts on success')}`, { parse_mode: 'HTML' })
  }

  // admin
  if (!isAdmin(uid)) return
  if (d === 'adm') return adminPanel(chatId)
  if (d === 'adm:stat') {
    const s = db.stats
    return bot.sendMessage(chatId, `🛡 ${B('LIVE STATS')}\n${RULE}\n👥 ${Object.keys(db.users).length} users\n💰 ${Object.values(db.users).reduce((a, b) => a + b.points, 0)} pts circulating\n🔥 ${s.obf} obf / ${s.deob} deob\n🧬 ${s.code} code / 🔤 ${s.text} ciphers\n🎁 ${s.refs} refs\n⏱ ${Math.floor((Date.now() - s.started) / 60000)} min`, { parse_mode: 'HTML', ...kb([backRow]) })
  }
  if (d === 'adm:users') {
    const list = Object.entries(db.users).sort((a, b) => b[1].joined - a[1].joined).slice(0, 12)
    const body = list.map(([id, v], i) => `${i + 1}. <code>${id}</code> ${esc(v.name || '?')} — ${v.points}p`).join('\n') || 'empty'
    return bot.sendMessage(chatId, `👥 ${B('RECENT USERS')}\n${RULE}\n${body}`, { parse_mode: 'HTML', ...kb([backRow]) })
  }
  if (d === 'adm:top') return leaderboard(chatId, 'refs')
  if (d.startsWith('adm:')) {
    const step = d.slice(4)
    const prompts = { find: 'Send the user ID to inspect.', add: 'Send: <code>id amount</code>', rem: 'Send: <code>id amount</code>', tr: 'Send: <code>id amount</code>', ban: 'Send the user ID to ban.', unban: 'Send the user ID to unban.', bc: 'Send the broadcast text.' }
    if (prompts[step]) { st(chatId).step = 'adm:' + step; return bot.sendMessage(chatId, prompts[step], { parse_mode: 'HTML' }) }
  }
})

async function leaderboard(chatId, field = 'points') {
  const list = Object.entries(db.users).sort((a, b) => b[1][field] - a[1][field]).slice(0, 10)
  const medals = ['🥇', '🥈', '🥉']
  const body = list.map(([id, v], i) => `${medals[i] || (i + 1) + '.'} ${esc(v.name || 'anon')} — ${B(v[field] + (field === 'points' ? ' pts' : ' invites'))}`).join('\n') || 'empty'
  await bot.sendMessage(chatId, `🏆 ${B('LEADERBOARD')}\n${RULE}\n${body}`, { parse_mode: 'HTML', ...kb([backRow]) })
}

// ---- message router ----
bot.on('message', async (msg) => {
  const chatId = msg.chat.id
  const uid = msg.from.id
  if (msg.text && msg.text.startsWith('/')) return
  const u = user(uid)
  if (u.banned && !isAdmin(uid)) return bot.sendMessage(chatId, '🚫 You are banned.')
  if (!(await gate(chatId, uid))) return
  const s = st(chatId)

  // admin steps
  if (s.step && s.step.startsWith('adm:')) {
    const kind = s.step.slice(4)
    const raw = (msg.text || '').trim()
    if (kind === 'bc') { s.step = null; return broadcast(chatId, raw) }
    const [idRaw, amountRaw] = raw.split(/\s+/)
    const target = String(idRaw || '').replace(/\D/g, '')
    if (!target) return bot.sendMessage(chatId, 'Invalid ID.')
    if (kind === 'find') {
      s.step = null
      const t = db.users[target]
      if (!t) return bot.sendMessage(chatId, 'User not found.')
      return bot.sendMessage(chatId, `🔎 <code>${target}</code>\n${esc(t.name || '?')}\n💰 ${t.points} pts\n👥 ${t.refs} refs\n🚫 banned: ${t.banned}\n📅 ${new Date(t.joined).toISOString().slice(0, 10)}`)
    }
    if (kind === 'ban' || kind === 'unban') {
      s.step = null; user(target).banned = kind === 'ban'; save()
      return bot.sendMessage(chatId, `✅ ${target} ${kind === 'ban' ? 'banned' : 'unbanned'}.`)
    }
    const amount = parseInt(amountRaw, 10)
    if (!Number.isFinite(amount) || amount <= 0) return bot.sendMessage(chatId, 'Usage: <code>id amount</code>', { parse_mode: 'HTML' })
    s.step = null
    if (kind === 'tr') {
      if (user(uid).points < amount) return bot.sendMessage(chatId, `❌ you only hold ${user(uid).points} pts.`)
      addPoints(uid, -amount); addPoints(target, amount)
      bot.sendMessage(chatId, `🎁 transferred ${amount} pts to ${target}.`)
      return bot.sendMessage(target, `🎁 ${B('POINTS RECEIVED')}\n+${amount} pts from an admin.`).catch(() => {})
    }
    const bal = addPoints(target, kind === 'add' ? amount : -amount)
    return bot.sendMessage(chatId, `✅ ${kind === 'add' ? 'added' : 'removed'} ${amount} — ${target} now holds ${bal}.`)
  }

  if (!s.codec) return bot.sendMessage(chatId, 'Pick a tool first.', menuKb(uid))
  const id = s.codec
  const c = CODECS[id]

  let code = null
  if (msg.document) {
    if (msg.document.file_size > MAX_BYTES) return bot.sendMessage(chatId, 'File too large (2 MB max).')
    const note = await bot.sendMessage(chatId, `${SPIN[0]} ${B('working')}`)
    const stop = await spin(bot, chatId, note.message_id, B('working'))
    try {
      const link = await bot.getFileLink(msg.document.file_id)
      const res = await fetch(link)
      code = Buffer.from(await res.arrayBuffer()).toString('utf8')
    } catch (e) { await stop(); return bot.sendMessage(chatId, `❌ ${e.message}`) }
    await stop()
    return finish(chatId, uid, id, code, msg.document.file_name)
  }
  if (msg.text && msg.text.trim()) {
    if (c.group === 'code' && c.lang === 'py') return bot.sendMessage(chatId, 'Python tools need a .py file.')
    return finish(chatId, uid, id, msg.text, 'text')
  }
})

async function finish(chatId, uid, id, input, name) {
  const note = await bot.sendMessage(chatId, `${SPIN[0]} ${B('processing')}`)
  const stop = await spin(bot, chatId, note.message_id, B('processing'))
  try {
    const r = applyCodec(id, input, name)
    await stop()
    await bot.deleteMessage(chatId, note.message_id).catch(() => {})
    const reward = rewardFor(id)
    const bal = addPoints(uid, reward)
    if (id === 'js_obf') db.stats.obf++
    else if (id === 'js_deob') db.stats.deob++
    else if (id.startsWith('t_')) db.stats.text++
    else db.stats.code++
    save()
    await bot.sendDocument(chatId, Buffer.from(r.out, 'utf8'), {
      caption: `✅ ${B(CODECS[id].label)} ${B('done')}\n${RULE}\n📥 ${input.length} → 📤 ${r.out.length} chars\n💰 +${reward} pts  •  ${bar(bal, 100)}\n${r.note ? '🔍 ' + r.note : ''}`,
      parse_mode: 'HTML',
    }, { filename: r.name, contentType: r.type })
  } catch (e) {
    await stop()
    await bot.deleteMessage(chatId, note.message_id).catch(() => {})
    bot.sendMessage(chatId, `❌ ${B('failed')} — ${esc(e.message)}`, { parse_mode: 'HTML' })
  }
}

bot.on('polling_error', (e) => console.error('poll:', e.message))
if (!BOT_TOKEN) { console.error('no token'); process.exit(1) }
console.log('RENOX v2 online')
process.on('SIGINT', () => { save(); process.exit(0) })
process.on('SIGTERM', () => { save(); process.exit(0) })