"""Genera las imágenes SVG del perfil (assets/*.svg) y scripts/fuentes.css.

Uso:  python scripts/generar_imagenes.py <carpeta-con-geist-latin.woff2-y-geist-mono-latin.woff2>
Requiere: pip install fonttools brotli

Las fuentes Geist (SIL Open Font License) se incrustan como subconjunto dentro de
cada SVG, así se ven igual en cualquier navegador sin cargar nada de afuera.
"""
import base64
import io
import os
import re
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

FUENTES = sys.argv[1]
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SALIDA = os.path.join(RAIZ, "assets")
SANS = os.path.join(FUENTES, "geist-latin.woff2")
MONO = os.path.join(FUENTES, "geist-mono-latin.woff2")
CARACTERES = "".join(map(chr, range(0x20, 0x7F))) + "áéíóúñÁÉÍÓÚÑüÜ¿¡·—–“”‘’…•©"

# Paleta
BLANCO = "#F4F7FF"
SUAVE = "#D5DFF5"
CUERPO = "#A9B5CE"
TENUE = "#6B7896"
AZUL = "#5AA2FF"
CIAN = "#2DD4EF"
VERDE = "#34D399"
P = 56  # margen


# ---------------------------------------------------------------- fuentes
def fuente_b64(ruta, texto=CARACTERES):
    f = TTFont(ruta)
    o = subset.Options()
    o.flavor = "woff2"
    o.layout_features = ["*"]
    o.hinting = False
    s = subset.Subsetter(o)
    s.populate(text=texto)
    s.subset(f)
    f.flavor = "woff2"
    b = io.BytesIO()
    f.save(b)
    return base64.b64encode(b.getvalue()).decode()


def font_css(sans=CARACTERES, mono=CARACTERES):
    css = (
        "@font-face{font-family:JDSans;font-weight:100 900;font-display:block;"
        f"src:url(data:font/woff2;base64,{fuente_b64(SANS, sans)}) format('woff2')}}"
    )
    if mono:
        css += (
            "@font-face{font-family:JDMono;font-weight:100 900;font-display:block;"
            f"src:url(data:font/woff2;base64,{fuente_b64(MONO, mono)}) format('woff2')}}"
        )
    return css


def caracteres_usados(cuerpo):
    """Devuelve (texto sans, texto mono) que aparece dentro de los <text> del SVG."""
    sans, mono = set(" "), set()
    for attrs, contenido in re.findall(r"<text([^>]*)>(.*?)</text>", cuerpo, flags=re.S):
        plano = re.sub(r"<[^>]+>", "", contenido)
        plano = plano.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
        es_mono = re.search(r'class="(?:[^"]* )?m(?: [^"]*)?"', attrs)
        (mono if es_mono else sans).update(plano)
    return "".join(sorted(sans)), "".join(sorted(mono))

_metricas = {}


def _met(mono, peso):
    k = (mono, peso)
    if k not in _metricas:
        f = TTFont(MONO if mono else SANS)
        if "fvar" in f:
            f = instancer.instantiateVariableFont(f, {"wght": peso})
        _metricas[k] = (f.getBestCmap(), f["hmtx"].metrics, f["head"].unitsPerEm)
    return _metricas[k]


def medir(s, tam, peso=400, mono=False, ls=0.0):
    cm, hm, upm = _met(mono, peso)
    return sum(hm[cm.get(ord(c), cm[32])][0] for c in s) * tam / upm + ls * len(s)


# ---------------------------------------------------------------- piezas
def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def t(x, y, s, tam, peso=400, color=BLANCO, mono=False, anchor=None, ls=None, cls=None, extra=""):
    a = f'<text x="{x:g}" y="{y:g}" font-size="{tam:g}" font-weight="{peso}" fill="{color}"'
    clases = " ".join(c for c in ("m" if mono else "", cls or "") if c)
    if clases:
        a += f' class="{clases}"'
    if anchor:
        a += f' text-anchor="{anchor}"'
    if ls is not None:
        a += f' letter-spacing="{ls:g}"'
    return f"{a}{extra}>{esc(s)}</text>"


def envolver(segs, tam, ancho):
    """segs: [(texto, peso, color)] -> líneas de segmentos que caben en `ancho`."""
    unidades = []  # cada unidad es una palabra (puede mezclar estilos), no se corta
    pegar = False
    for texto, peso, color in segs:
        for parte in re.findall(r"\S+\s*|\s+", texto):
            if pegar and unidades and not parte[0].isspace():
                unidades[-1].append((parte, peso, color))
            else:
                unidades.append([(parte, peso, color)])
            pegar = not parte[-1].isspace()
    lineas, actual, ancho_act = [[]], 0, 0.0
    for u in unidades:
        w_sin = sum(medir(p.rstrip() if i == len(u) - 1 else p, tam, pe) for i, (p, pe, _) in enumerate(u))
        w_con = sum(medir(p, tam, pe) for p, pe, _ in u)
        if lineas[-1] and ancho_act + w_sin > ancho:
            lineas.append([])
            ancho_act = 0.0
        lineas[-1].extend(u)
        ancho_act += w_con
    return lineas


def rica(x, y, linea, tam):
    tsp = []
    for texto, peso, color in linea:
        tsp.append(f'<tspan font-weight="{peso}" fill="{color}">{esc(texto)}</tspan>')
    return f'<text x="{x:g}" y="{y:g}" font-size="{tam:g}">{"".join(tsp)}</text>'


def parrafo(x, y, segs, tam, ancho, alto_linea):
    out = []
    for ln in envolver(segs, tam, ancho):
        out.append(rica(x, y, ln, tam))
        y += alto_linea
    return "".join(out), y


def kicker(x, y, texto):
    return (
        f'<rect x="{x}" y="{y - 5}" width="20" height="2" rx="1" fill="url(#tg)"/>'
        + t(x + 30, y, texto, 12.5, 500, CIAN, mono=True, ls=2.2)
    )


ICONOS = {
    "pantalla": '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4M3 8h18"/>',
    "datos": '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    "escudo": '<path d="M12 3l8 3v6c0 5-3.4 8.3-8 9.5C7.4 20.3 4 17 4 12V6z"/><path d="M9 12l2 2 4-4"/>',
    "codigo": '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
    "correo": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    "flecha": '<path d="M7 17L17 7M8 7h9v9"/>',
}


def icono(nombre, x, y, tam=24, color=AZUL, grosor=1.8):
    s = tam / 24
    return (
        f'<g transform="translate({x:g} {y:g}) scale({s:g})" fill="none" stroke="{color}" '
        f'stroke-width="{grosor / s:g}" stroke-linecap="round" stroke-linejoin="round">{ICONOS[nombre]}</g>'
    )


def vidrio(x, y, w, h, rx=16):
    return (
        f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="{rx}" '
        'fill="#fff" fill-opacity=".04" stroke="#fff" stroke-opacity=".09"/>'
    )


def pastilla(x, y, texto, punto=None, tam=14, alto=32, color=SUAVE, izq=None, der=16):
    tw = medir(texto, tam, 500)
    izq = izq or (30 if punto else 16)
    w = izq + tw + der
    out = (
        f'<rect x="{x:g}" y="{y:g}" width="{w:.1f}" height="{alto}" rx="{alto / 2:g}" '
        'fill="#fff" fill-opacity=".05" stroke="#fff" stroke-opacity=".1"/>'
    )
    if punto:
        out += f'<circle cx="{x + izq - 14:g}" cy="{y + alto / 2:g}" r="4" fill="{punto}"/>'
    out += t(x + izq, y + alto / 2 + tam * 0.36, texto, tam, 500, color)
    return out, w


ANIM = (
    "text{font-family:JDSans,'Segoe UI',system-ui,sans-serif}"
    ".m{font-family:JDMono,ui-monospace,Consolas,monospace;font-variant-ligatures:none;"
    "font-feature-settings:'liga' 0,'calt' 0}"
    ".o1{animation:o1 18s ease-in-out infinite alternate}"
    ".o2{animation:o2 22s ease-in-out infinite alternate}"
    ".o3{animation:o3 26s ease-in-out infinite alternate}"
    "@keyframes o1{to{transform:translate(-90px,50px)}}"
    "@keyframes o2{to{transform:translate(80px,-40px)}}"
    "@keyframes o3{to{transform:translate(-50px,-60px)}}"
)


def marco(w, h, cuerpo, titulo, orbes, css="", rx=24, rejilla=True):
    orb = "".join(
        f'<circle class="{c}" cx="{x}" cy="{y}" r="{r}" fill="url(#{g})"/>' for c, x, y, r, g in orbes
    )
    rej = (
        f'<rect width="{w}" height="{h}" fill="url(#rj)" mask="url(#mr)"/>' if rejilla else ""
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-labelledby="ti">
<title id="ti">{esc(titulo)}</title>
<style>{font_css(*caracteres_usados(cuerpo))}{ANIM}{css}@media (prefers-reduced-motion:reduce){{*{{animation:none!important}}}}</style>
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A1024"/><stop offset="1" stop-color="#0C1839"/></linearGradient>
<radialGradient id="ob"><stop offset="0" stop-color="#2563EB" stop-opacity=".55"/><stop offset="1" stop-color="#2563EB" stop-opacity="0"/></radialGradient>
<radialGradient id="oc"><stop offset="0" stop-color="#06B6D4" stop-opacity=".32"/><stop offset="1" stop-color="#06B6D4" stop-opacity="0"/></radialGradient>
<radialGradient id="ov"><stop offset="0" stop-color="#6D28D9" stop-opacity=".30"/><stop offset="1" stop-color="#6D28D9" stop-opacity="0"/></radialGradient>
<linearGradient id="tg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5AA2FF"/><stop offset="1" stop-color="#2DD4EF"/></linearGradient>
<linearGradient id="mk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3B82F6"/><stop offset="1" stop-color="#22D3EE"/></linearGradient>
<linearGradient id="bd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity=".05"/></linearGradient>
<pattern id="rj" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#fff" stroke-opacity=".05"/></pattern>
<radialGradient id="fd" cx=".85" cy="0" r="1"><stop offset="0" stop-color="#fff"/><stop offset=".65" stop-color="#fff" stop-opacity="0"/></radialGradient>
<mask id="mr"><rect width="{w}" height="{h}" fill="url(#fd)"/></mask>
<clipPath id="cl"><rect width="{w}" height="{h}" rx="{rx}"/></clipPath>
</defs>
<g clip-path="url(#cl)"><rect width="{w}" height="{h}" fill="url(#bg)"/>{orb}{rej}</g>
{cuerpo}
<rect x=".5" y=".5" width="{w - 1}" height="{h - 1}" rx="{rx - 0.5}" fill="none" stroke="url(#bd)"/>
</svg>
"""


def guardar(nombre, svg):
    with open(os.path.join(SALIDA, nombre), "w", encoding="utf-8", newline="\n") as f:
        f.write(svg)
    print(f"{nombre}: {len(svg.encode()) / 1024:.0f} KB")


# ---------------------------------------------------------------- imágenes
def banner():
    W, H = 1000, 524
    b = []
    # fila superior
    b.append('<rect x="56" y="52" width="44" height="44" rx="12" fill="url(#mk)"/>')
    b.append(t(78, 80.5, "JD", 17, 700, "#06122B", anchor="middle", ls=-0.3))
    b.append(t(114, 70, "José Junior Durán Contreras", 15, 600, BLANCO))
    b.append(t(114, 90, "github.com/JoseJuniorDuran", 12.5, 400, TENUE, mono=True))
    chip_txt = "República Dominicana"
    cw = 34 + medir(chip_txt, 13.5, 500) + 16
    cx = W - P - cw
    b.append(
        f'<rect x="{cx:.1f}" y="58" width="{cw:.1f}" height="32" rx="16" fill="#fff" fill-opacity=".05" stroke="#fff" stroke-opacity=".1"/>'
        f'<circle class="pulso" cx="{cx + 18:.1f}" cy="74" r="4" fill="none" stroke="{VERDE}" stroke-width="2"/>'
        f'<circle cx="{cx + 18:.1f}" cy="74" r="4" fill="{VERDE}"/>'
    )
    b.append(t(cx + 32, 78.8, chip_txt, 13.5, 500, SUAVE))

    # titular
    b.append(kicker(P, 168, "SOFTWARE DEVELOPER · FULL STACK"))
    b.append(t(P, 232, "Construyo software", 52, 700, BLANCO, ls=-1.6))
    b.append(t(P, 292, "seguro, escalable", 52, 700, BLANCO, ls=-1.6))
    b.append(t(P, 352, "y eficiente.", 52, 700, "url(#tg)", ls=-1.6))
    seg = [
        ("Desarrollador ", 400, CUERPO),
        ("Full Stack web y móvil", 600, SUAVE),
        (", estudiante de Desarrollo de Software en el ", 400, CUERPO),
        ("ITLA", 600, SUAVE),
        (".", 400, CUERPO),
    ]
    txt, _ = parrafo(P, 396, seg, 17, 480, 27)
    b.append(txt)
    x = P
    for etiqueta, punto in (("Web & Mobile", AZUL), ("Ciberseguridad", VERDE), ("Clean code", CIAN)):
        p, w = pastilla(x, 450, etiqueta, punto, tam=13, alto=30)
        b.append(p)
        x += w + 8

    # terminal
    th = 74 + 7 * 27 + 46
    tx, ty, tw = 590, 480 - th, W - P - 590
    b.append(
        f'<rect x="{tx}" y="{ty}" width="{tw}" height="{th}" rx="16" fill="#060A16" fill-opacity=".72" stroke="#fff" stroke-opacity=".1"/>'
        f'<path d="M{tx} {ty + 40}h{tw}" stroke="#fff" stroke-opacity=".08"/>'
    )
    for i, c in enumerate(("#FF5F57", "#FEBC2E", "#28C840")):
        b.append(f'<circle cx="{tx + 22 + i * 18}" cy="{ty + 20}" r="5.5" fill="{c}"/>')
    b.append(t(tx + tw / 2 + 20, ty + 24.5, "jose@itla: ~", 12, 400, TENUE, mono=True, anchor="middle"))
    lx, ly, paso, tm = tx + 22, ty + 74, 27, 13
    filas = [
        [("~ $ ", AZUL), ("whoami", BLANCO)],
        [("José Junior Durán · Full Stack", CUERPO)],
        [("~ $ ", AZUL), ("cat stack.txt", BLANCO)],
        [("TypeScript  React  Next.js", CUERPO)],
        [("Node.js  Python  PostgreSQL", CUERPO)],
        [("~ $ ", AZUL), ("./enfoque --ahora", BLANCO)],
        [("[ok] ", VERDE), ("seguro · escalable · limpio", CUERPO)],
        [("~ $ ", AZUL)],
    ]
    for i, fila in enumerate(filas):
        tsp = "".join(f'<tspan fill="{c}">{esc(s)}</tspan>' for s, c in fila)
        b.append(
            f'<text class="m ln" style="animation-delay:{0.35 + i * 0.45:.2f}s" x="{lx}" y="{ly + i * paso}" '
            f'font-size="{tm}" xml:space="preserve">{tsp}</text>'
        )
    cur_x = lx + medir("~ $ ", tm, 400, mono=True)
    cur_y = ly + (len(filas) - 1) * paso
    b.append(
        f'<rect class="cur" x="{cur_x:.1f}" y="{cur_y - 12}" width="8" height="16" rx="1.5" fill="{AZUL}" '
        f'style="animation-delay:{0.35 + (len(filas) - 1) * 0.45:.2f}s,{0.35 + len(filas) * 0.45:.2f}s"/>'
    )

    css = (
        ".ln{opacity:0;animation:ver .25s ease-out forwards}"
        "@keyframes ver{to{opacity:1}}"
        ".cur{opacity:0;animation:ver .01s forwards,parp 1.1s steps(1) infinite}"
        "@keyframes parp{50%{opacity:0}}"
        ".pulso{transform-box:fill-box;transform-origin:center;animation:pulso 2.4s ease-out infinite}"
        "@keyframes pulso{0%{transform:scale(1);opacity:.9}100%{transform:scale(3.2);opacity:0}}"
    )
    orbes = [("o1", 860, 40, 380, "ob"), ("o2", 980, 470, 300, "oc"), ("o3", 120, 520, 320, "ov")]
    titulo = (
        "José Junior Durán Contreras — Software Developer Full Stack (web y móvil) en República Dominicana. "
        "Construyo software seguro, escalable y eficiente."
    )
    guardar("banner.svg", marco(W, H, "".join(b), titulo, orbes, css))


def sobre_mi():
    W = 1000
    b = []
    y = 92
    b.append(kicker(P, y, "01 / SOBRE MÍ"))
    y += 58
    b.append(t(P, y, "Quién soy", 46, 700, BLANCO, ls=-1.4))
    y += 46
    seg = [
        ("Soy ", 400, CUERPO),
        ("José Junior Durán Contreras", 600, BLANCO),
        (", desarrollador de software ", 400, CUERPO),
        ("Full Stack web y móvil", 600, BLANCO),
        (" de ", 400, CUERPO),
        ("República Dominicana", 600, BLANCO),
        (
            ". Me enfoco en construir soluciones seguras, escalables y eficientes. "
            "Actualmente estudio Desarrollo de Software en el ",
            400,
            CUERPO,
        ),
        ("ITLA (Instituto Tecnológico de Las Américas)", 600, BLANCO),
        (", donde fortalezco mis bases en arquitectura, buenas prácticas y seguridad.", 400, CUERPO),
    ]
    txt, y = parrafo(P, y, seg, 18.5, W - 2 * P, 31)
    b.append(txt)

    y += 54
    b.append(t(P, y, "Qué hago", 46, 700, BLANCO, ls=-1.4))
    y += 32
    tarjetas = [
        ("pantalla", "Interfaces claras.", "Pantallas web y móviles rápidas, accesibles y fáciles de entender desde el primer toque."),
        ("datos", "Backend sólido.", "APIs REST y modelos de datos con Node.js, Python y PostgreSQL que aguantan usuarios reales."),
        ("escudo", "Seguridad primero.", "Autenticación, permisos y datos protegidos desde el diseño. Me apasiona el hacking ético."),
        ("codigo", "Código mantenible.", "Principios SOLID, clean code y una arquitectura pensada para crecer sin romperse."),
    ]
    cw, gap = (W - 2 * P - 16) / 2, 16
    ch = 138
    for i, (ic, tit, desc) in enumerate(tarjetas):
        x = P + (i % 2) * (cw + gap)
        yy = y + (i // 2) * (ch + gap)
        b.append(vidrio(x, yy, cw, ch))
        b.append(
            f'<rect x="{x + 24:g}" y="{yy + 26:g}" width="44" height="44" rx="12" fill="#3B82F6" fill-opacity=".12" stroke="#5AA2FF" stroke-opacity=".35"/>'
        )
        b.append(icono(ic, x + 34, yy + 36, 24))
        b.append(t(x + 88, yy + 46, tit, 19, 600, BLANCO, ls=-0.3))
        d, _ = parrafo(x + 88, yy + 74, [(desc, 400, CUERPO)], 15, cw - 88 - 24, 22)
        b.append(d)
    y += 2 * ch + gap
    H = int(y + 56)
    orbes = [("o1", 900, 60, 360, "ob"), ("o2", 60, H - 40, 340, "oc"), ("o3", 980, H - 80, 280, "ov")]
    titulo = (
        "Sobre mí: José Junior Durán Contreras, desarrollador Full Stack web y móvil de República Dominicana, "
        "estudiante de Desarrollo de Software en el ITLA. Qué hago: interfaces claras, backend sólido, "
        "seguridad primero y código mantenible."
    )
    guardar("sobre-mi.svg", marco(W, H, "".join(b), titulo, orbes))


def vision():
    W = 1000
    b = []
    y = 92
    b.append(kicker(P, y, "02 / CÓMO PIENSO"))
    y += 58
    b.append(t(P, y, "Visión", 46, 700, BLANCO, ls=-1.4))
    y += 36
    cx, cy, cwid, chei = P, y, W - 2 * P, 318
    b.append(vidrio(cx, cy, cwid, chei, rx=22))
    b.append(t(cx + 50, cy + 126, "“", 110, 700, "url(#tg)", extra=' opacity=".9"'))
    qy = cy + 150
    b.append(t(cx + 56, qy, "La simplicidad es la máxima", 36, 650, BLANCO, ls=-1))
    b.append(t(cx + 56, qy + 46, "sofisticación.", 36, 650, BLANCO, ls=-1))
    sub = [
        ("El código no solo debe funcionar: debe ser ", 400, CUERPO),
        ("legible, eficiente y escalable.", 600, BLANCO),
    ]
    d, _ = parrafo(cx + 56, qy + 96, sub, 18, 470, 28)
    b.append(d)
    nota = [
        (
            "Aplico principios SOLID y clean code, pienso en la seguridad desde el primer día "
            "y siempre estoy aprendiendo nuevas tecnologías.",
            400,
            CUERPO,
        )
    ]
    nx = cx + cwid - 44 - 300
    b.append(f'<path d="M{nx - 28} {qy - 30}v164" stroke="#fff" stroke-opacity=".1"/>')
    d, _ = parrafo(nx, qy + 52, nota, 15, 300, 24)
    b.append(d)
    H = int(cy + chei + 56)
    orbes = [("o1", 760, 260, 360, "ob"), ("o2", 120, 80, 260, "oc"), ("o3", 980, 40, 260, "ov")]
    titulo = (
        "Visión: “La simplicidad es la máxima sofisticación.” El código no solo debe funcionar: "
        "debe ser legible, eficiente y escalable."
    )
    guardar("vision.svg", marco(W, H, "".join(b), titulo, orbes))


STACK = [
    ("Lenguajes", [("Python", "#4B8BBE"), ("JavaScript", "#F7DF1E"), ("TypeScript", "#4E9BEA"), ("C++", "#6FA3D9"), ("C#", "#A779E9"), ("SQL", "#F29111"), ("Bash", "#5FBF3A")]),
    ("Frontend", [("React", "#61DAFB"), ("Next.js", "#FFFFFF"), ("HTML5", "#E96A3F"), ("CSS3", "#4B8BF5"), ("Tailwind CSS", "#38BDF8"), ("Bootstrap", "#9B7BE0"), ("Sass", "#E07CAB")]),
    ("Backend y APIs", [("Node.js", "#6CC24A"), ("Express", "#D5DFF5"), ("Flask", "#D5DFF5"), ("FastAPI", "#05B39E"), ("REST APIs", "#5AA2FF")]),
    ("Bases de datos", [("PostgreSQL", "#6C8EF0"), ("MySQL", "#F29111"), ("MongoDB", "#47A248"), ("SQLite", "#44A8E0")]),
    ("DevOps y Cloud", [("Docker", "#2496ED"), ("AWS", "#FF9900"), ("Azure", "#3A9BEA"), ("Google Cloud", "#5C9DF5"), ("GitHub Actions", "#4A9EFF"), ("Linux", "#FCC624"), ("Nginx", "#22B05A"), ("Vercel", "#FFFFFF")]),
    ("Ciberseguridad", [("Kali Linux", "#5BA3E0"), ("Wireshark", "#3C9AD0"), ("Burp Suite", "#FF6633"), ("Metasploit", "#2EA6DD")]),
    ("Herramientas", [("Git", "#F05032"), ("GitHub", "#FFFFFF"), ("VS Code", "#3BA2F0"), ("Postman", "#FF6C37"), ("Figma", "#A259FF"), ("npm", "#E0484F")]),
]


def stack():
    W = 1000
    b = []
    y = 92
    b.append(kicker(P, y, "03 / STACK"))
    y += 58
    b.append(t(P, y, "Herramientas", 46, 700, BLANCO, ls=-1.4))
    y += 36
    top = y
    col = 200
    x0 = P + col + 20
    xmax = W - P - 20
    filas = []
    for idx, (nombre, items) in enumerate(STACK):
        # repartir pastillas en líneas
        lineas, x = [[]], x0
        for texto, color in items:
            w = 28 + medir(texto, 13.5, 500) + 14
            if lineas[-1] and x + w > xmax:
                lineas.append([])
                x = x0
            lineas[-1].append((texto, color))
            x += w + 7
        alto = 18 * 2 + len(lineas) * 32 + (len(lineas) - 1) * 8
        filas.append((idx, nombre, lineas, y, alto))
        y += alto
    alto_tabla = y - top
    b.append(vidrio(P, top, W - 2 * P, alto_tabla, rx=18))
    b.append(
        f'<path d="M{P + col} {top}v{alto_tabla}" stroke="#fff" stroke-opacity=".08"/>'
    )
    for idx, nombre, lineas, fy, alto in filas:
        if idx:
            b.append(f'<path d="M{P} {fy}h{W - 2 * P}" stroke="#fff" stroke-opacity=".07"/>')
        mid = fy + alto / 2
        b.append(t(P + 24, mid + 4.5, f"{idx + 1:02d}", 12, 500, TENUE, mono=True))
        b.append(t(P + 56, mid + 6, nombre, 16.5, 500, BLANCO))
        ly = fy + 18
        for linea in lineas:
            x = x0
            for texto, color in linea:
                p, w = pastilla(x, ly, texto, color, tam=13.5, izq=28, der=14)
                b.append(p)
                x += w + 7
            ly += 40
    H = int(y + 56)
    orbes = [("o1", 920, 80, 360, "ob"), ("o2", 80, H - 60, 320, "oc"), ("o3", 600, H + 40, 260, "ov")]
    titulo = "Stack y herramientas: " + "; ".join(
        f"{n}: " + ", ".join(i for i, _ in items) for n, items in STACK
    )
    guardar("stack.svg", marco(W, H, "".join(b), titulo, orbes))


def contacto():
    W, H = 1000, 344
    b = []
    b.append(kicker(P, 92, "05 / CONTACTO"))
    b.append(t(P, 162, "Construyamos", 54, 700, BLANCO, ls=-1.8))
    b.append(t(P, 224, "algo juntos.", 54, 700, "url(#tg)", ls=-1.8))
    rx0 = 590
    seg = [
        ("Mi bandeja de entrada está siempre abierta para ", 400, CUERPO),
        ("nuevas ideas, proyectos u oportunidades.", 600, BLANCO),
    ]
    d, yy = parrafo(rx0, 138, seg, 18, W - P - rx0, 29)
    b.append(d)
    b.append(t(rx0, yy + 22, "Escríbeme por LinkedIn o por correo", 12.5, 400, TENUE, mono=True))
    ax = rx0 + medir("Escríbeme por LinkedIn o por correo", 12.5, 400, mono=True) + 10
    b.append(
        f'<g class="baja"><path d="M{ax + 6:.1f} {yy + 9}v14M{ax:.1f} {yy + 17}l6 6 6-6" fill="none" '
        f'stroke="{CIAN}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>'
    )
    b.append(f'<path d="M{P} {H - 48}h{W - 2 * P}" stroke="#fff" stroke-opacity=".08"/>')
    b.append(t(P, H - 22, "Software seguro, escalable y eficiente — desde República Dominicana.", 13.5, 400, TENUE))
    css = ".baja{animation:baja 1.6s ease-in-out infinite}@keyframes baja{50%{transform:translateY(4px)}}"
    orbes = [("o1", 900, 40, 340, "ob"), ("o2", 300, 360, 300, "oc"), ("o3", 1000, 300, 240, "ov")]
    titulo = "Contacto: construyamos algo juntos. Mi bandeja de entrada está siempre abierta para nuevas ideas, proyectos u oportunidades."
    guardar("contacto.svg", marco(W, H, "".join(b), titulo, orbes, css))


def tarjeta(nombre, etiqueta, valor, icono_svg, titulo):
    W, H = 492, 120
    b = [icono_svg]
    b.append(t(96, 52, etiqueta, 12, 500, TENUE, mono=True, ls=1.8))
    b.append(t(96, 80, valor, 19, 600, BLANCO, ls=-0.3))
    b.append(
        f'<rect x="{W - 64}" y="{H / 2 - 18:g}" width="36" height="36" rx="18" fill="#fff" fill-opacity=".06" stroke="#fff" stroke-opacity=".12"/>'
    )
    b.append(icono("flecha", W - 55, H / 2 - 9, 18, SUAVE, 1.8))
    orbes = [("o1", 430, 0, 220, "ob"), ("o2", 60, 140, 180, "oc")]
    guardar(nombre, marco(W, H, "".join(b), titulo, orbes, rx=20, rejilla=False))


def main():
    os.makedirs(SALIDA, exist_ok=True)
    banner()
    sobre_mi()
    vision()
    stack()
    contacto()
    tarjeta(
        "linkedin.svg",
        "LINKEDIN",
        "José Junior Durán Contreras",
        '<rect x="28" y="36" width="48" height="48" rx="12" fill="#0A66C2"/>'
        + t(52, 68.5, "in", 23, 700, "#FFFFFF", anchor="middle", ls=-0.5),
        "Abrir mi perfil de LinkedIn",
    )
    tarjeta(
        "correo.svg",
        "CORREO",
        "josejuniorduran13@gmail.com",
        '<rect x="28" y="36" width="48" height="48" rx="12" fill="url(#mk)"/>' + icono("correo", 40, 48, 24, "#06122B", 2),
        "Escribirme un correo a josejuniorduran13@gmail.com",
    )
    with open(os.path.join(RAIZ, "scripts", "fuentes.css"), "w", encoding="utf-8", newline="\n") as f:
        f.write(font_css() +"\n")


if __name__ == "__main__":
    main()
