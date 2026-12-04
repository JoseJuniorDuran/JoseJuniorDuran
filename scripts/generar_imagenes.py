"""Genera las imágenes SVG del perfil (assets/*.svg) y scripts/fuentes.css.

Uso:      python scripts/generar_imagenes.py
Requiere: pip install fonttools brotli

Tipografía (SIL Open Font License, archivos y licencias en scripts/fuentes/):
  - Bricolage Grotesque: titulares
  - Instrument Sans: texto
  - Instrument Serif cursiva: palabras destacadas
Se incrustan como subconjunto dentro de cada SVG, así se ven igual en cualquier navegador.
Logos de marcas: Simple Icons (CC0). Íconos de interfaz: Lucide (ISC). Ver scripts/iconos.json.
"""
import base64
import io
import json
import os

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
SALIDA = os.path.join(RAIZ, "assets")
FUENTES = {
    "h": os.path.join(AQUI, "fuentes", "bricolage-grotesque.woff2"),
    "b": os.path.join(AQUI, "fuentes", "instrument-sans.woff2"),
    "s": os.path.join(AQUI, "fuentes", "instrument-serif-italic.woff2"),
}
FAMILIA = {"h": "JDHead", "b": "JDSans", "s": "JDSerif"}
PESOS = {"h": "200 800", "b": "400 700", "s": "400"}
ICONOS = json.load(open(os.path.join(AQUI, "iconos.json"), encoding="utf-8"))
CARACTERES = "".join(map(chr, range(0x20, 0x7F))) + "áéíóúñÁÉÍÓÚÑüÜ¿¡·—–“”‘’…•"

# Paleta
BLANCO = "#F5F8FF"
SUAVE = "#D7E1F5"
CUERPO = "#AEBAD3"
TENUE = "#7584A3"
ACENTO = "#8EC5FF"
P = 56  # margen

# ---------------------------------------------------------------- fuentes
_b64 = {}
_metricas = {}
USO = {"h": set(), "b": set(), "s": set()}  # caracteres usados en la imagen actual


def usar(fam, texto):
    USO[fam].update(texto)


def fuente_b64(fam, texto):
    clave = (fam, texto)
    if clave not in _b64:
        f = TTFont(FUENTES[fam])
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
        _b64[clave] = base64.b64encode(b.getvalue()).decode()
    return _b64[clave]


def font_css(usados):
    css = ""
    for fam in ("h", "b", "s"):
        texto = "".join(sorted(set(usados.get(fam, "")) | {" "}))
        if len(texto) > 1:
            css += (
                f"@font-face{{font-family:{FAMILIA[fam]};font-weight:{PESOS[fam]};font-display:block;"
                f"src:url(data:font/woff2;base64,{fuente_b64(fam, texto)}) format('woff2')}}"
            )
    return css


def medir(s, tam, peso=400, fam="b", ls=0.0):
    clave = (fam, peso)
    if clave not in _metricas:
        f = TTFont(FUENTES[fam])
        if "fvar" in f:
            eje = {a.axisTag: a for a in f["fvar"].axes}["wght"]
            f = instancer.instantiateVariableFont(f, {"wght": min(max(peso, eje.minValue), eje.maxValue)})
        _metricas[clave] = (f.getBestCmap(), f["hmtx"].metrics, f["head"].unitsPerEm)
    cm, hm, upm = _metricas[clave]
    return sum(hm[cm.get(ord(c), cm[32])][0] for c in s) * tam / upm + ls * len(s)


# ---------------------------------------------------------------- texto
def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


CLASE = {"h": ' class="h"', "b": "", "s": ' class="s"'}


def ls_de(fam, tam):
    return -0.022 * tam if fam == "h" else 0


def t(x, y, s, tam, peso=400, color=BLANCO, fam="b", anchor=None, ls=None, extra=""):
    usar(fam, s)
    if ls is None:
        ls = ls_de(fam, tam)
    a = f'<text x="{x:g}" y="{y:g}" font-size="{tam:g}" font-weight="{peso}" fill="{color}"{CLASE[fam]}'
    if anchor:
        a += f' text-anchor="{anchor}"'
    if ls:
        a += f' letter-spacing="{ls:.2f}"'
    return f"{a}{extra}>{esc(s)}</text>"


def seg(texto, peso=400, color=CUERPO, fam="b", tam=None):
    return (texto, peso, color, fam, tam)


def ancho(segs, tam):
    return sum(medir(x, z or tam, p, f, ls_de(f, z or tam)) for x, p, _, f, z in segs)


def envolver(segs, tam, ancho_max):
    """Corta segmentos con estilos mezclados en líneas que caben en ancho_max."""
    import re

    unidades, pegar = [], False
    for texto, peso, color, fam, z in segs:
        for parte in re.findall(r"\S+\s*|\s+", texto):
            pieza = (parte, peso, color, fam, z)
            if pegar and unidades and not parte[0].isspace():
                unidades[-1].append(pieza)
            else:
                unidades.append([pieza])
            pegar = not parte[-1].isspace()
    lineas, actual = [[]], 0.0
    for u in unidades:
        sin_espacio = [(p.rstrip() if i == len(u) - 1 else p, pe, c, f, z) for i, (p, pe, c, f, z) in enumerate(u)]
        if lineas[-1] and actual + ancho(sin_espacio, tam) > ancho_max:
            lineas.append([])
            actual = 0.0
        lineas[-1].extend(u)
        actual += ancho(u, tam)
    return lineas


def rica(x, y, linea, tam, anchor=None):
    partes = []
    for texto, peso, color, fam, z in linea:
        usar(fam, texto)
        extra = f' font-size="{z:g}"' if z else ""
        ls = ls_de(fam, z or tam)
        if ls:
            extra += f' letter-spacing="{ls:.2f}"'
        partes.append(f'<tspan font-weight="{peso}" fill="{color}"{CLASE[fam]}{extra}>{esc(texto)}</tspan>')
    a = f' text-anchor="{anchor}"' if anchor else ""
    return f'<text x="{x:g}" y="{y:g}" font-size="{tam:g}"{a}>{"".join(partes)}</text>'


def parrafo(x, y, segs, tam, ancho_max, alto_linea):
    out = []
    for ln in envolver(segs, tam, ancho_max):
        out.append(rica(x, y, ln, tam))
        y += alto_linea
    return "".join(out), y


def titulo(x, y, partes, tam=50):
    """partes: [(texto, 'h' | 's')]; 's' sale en serif cursiva con el color de acento."""
    segs = [
        seg(tx, 400, ACENTO, "s", round(tam * 1.16, 1)) if f == "s" else seg(tx, 800, BLANCO, "h")
        for tx, f in partes
    ]
    return rica(x, y, segs, tam)


# ---------------------------------------------------------------- gráficos
def logo(slug, x, y, tam, color):
    s = tam / 24
    return f'<path transform="translate({x:g} {y:g}) scale({s:g})" fill="{color}" d="{ICONOS["logos"][slug]}"/>'


def icono(nombre, x, y, tam=24, color=ACENTO, grosor=1.75):
    s = tam / 24
    dentro = "".join(
        f"<{tag} " + " ".join(f'{k}="{v}"' for k, v in attrs.items()) + "/>" for tag, attrs in ICONOS["iconos"][nombre]
    )
    return (
        f'<g transform="translate({x:g} {y:g}) scale({s:g})" fill="none" stroke="{color}" '
        f'stroke-width="{grosor / s:g}" stroke-linecap="round" stroke-linejoin="round">{dentro}</g>'
    )


def marca(ref, x, y, tam, color):
    """ref es un slug de Simple Icons o 'lu:nombre' para un ícono de Lucide."""
    if ref.startswith("lu:"):
        return icono(ref[3:], x, y, tam, color, 1.9)
    return logo(ref, x, y, tam, color)


def vidrio(x, y, w, h, rx=18, op=".045"):
    return (
        f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="{rx}" '
        f'fill="#fff" fill-opacity="{op}" stroke="#fff" stroke-opacity=".1"/>'
    )


def chip(x, y, texto, ref, color, tam=14, alto=38):
    w = 12 + 18 + 9 + medir(texto, tam, 500) + 14
    out = vidrio(x, y, round(w, 1), alto, rx=12)
    out += marca(ref, x + 12, y + (alto - 18) / 2, 18, color)
    out += t(x + 39, y + alto / 2 + tam * 0.36, texto, tam, 500, SUAVE)
    return out, w


ESTILO = (
    "text{font-family:JDSans,'Segoe UI',system-ui,sans-serif}"
    ".h{font-family:JDHead,'Segoe UI',system-ui,sans-serif}"
    ".s{font-family:JDSerif,Georgia,serif}"
    ".o1{animation:o1 18s ease-in-out infinite alternate}"
    ".o2{animation:o2 22s ease-in-out infinite alternate}"
    ".o3{animation:o3 26s ease-in-out infinite alternate}"
    "@keyframes o1{to{transform:translate(-90px,50px)}}"
    "@keyframes o2{to{transform:translate(80px,-40px)}}"
    "@keyframes o3{to{transform:translate(-50px,-60px)}}"
)


def marco(w, h, cuerpo, titulo_alt, orbes, css="", rx=24, rejilla=True):
    orb = "".join(f'<circle class="{c}" cx="{x}" cy="{y}" r="{r}" fill="url(#{g})"/>' for c, x, y, r, g in orbes)
    rej = f'<rect width="{w}" height="{h}" fill="url(#rj)" mask="url(#mr)"/>' if rejilla else ""
    fuentes = font_css({k: "".join(v) for k, v in USO.items()})
    for v in USO.values():
        v.clear()
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-labelledby="ti">
<title id="ti">{esc(titulo_alt)}</title>
<style>{fuentes}{ESTILO}{css}@media (prefers-reduced-motion:reduce){{*{{animation:none!important}}}}</style>
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A1024"/><stop offset="1" stop-color="#0C1839"/></linearGradient>
<radialGradient id="ob"><stop offset="0" stop-color="#2563EB" stop-opacity=".5"/><stop offset="1" stop-color="#2563EB" stop-opacity="0"/></radialGradient>
<radialGradient id="oc"><stop offset="0" stop-color="#0EA5E9" stop-opacity=".26"/><stop offset="1" stop-color="#0EA5E9" stop-opacity="0"/></radialGradient>
<radialGradient id="ov"><stop offset="0" stop-color="#4F46E5" stop-opacity=".24"/><stop offset="1" stop-color="#4F46E5" stop-opacity="0"/></radialGradient>
<linearGradient id="bd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity=".05"/></linearGradient>
<pattern id="rj" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#fff" stroke-opacity=".04"/></pattern>
<radialGradient id="fd" cx=".85" cy="0" r="1"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>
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
DESTACADOS = [  # cuadrícula del banner
    ("typescript", "#4E9BEA"), ("react", "#61DAFB"), ("nextdotjs", BLANCO),
    ("nodedotjs", "#6CC24A"), ("python", "#FFD43B"), ("postgresql", "#7FA3F5"),
    ("tailwindcss", "#38BDF8"), ("docker", "#2496ED"), ("git", "#F05032"),
]


def banner():
    W, H = 1000, 486
    b = []
    # identidad
    b.append('<rect x="56" y="50" width="46" height="46" rx="14" fill="#2F6BFF"/>')
    b.append(t(79, 82, "jd", 31, 400, "#FFFFFF", fam="s", anchor="middle"))
    b.append(t(116, 69, "José Junior Durán Contreras", 15.5, 600, BLANCO))
    b.append(t(116, 90, "@JoseJuniorDuran", 13, 400, TENUE))
    lugar = "República Dominicana"
    cw = 12 + 16 + 8 + medir(lugar, 13.5, 500) + 16
    cx = W - P - cw
    b.append(vidrio(cx, 56, round(cw, 1), 34, rx=17))
    b.append(icono("map-pin", cx + 12, 65, 16, ACENTO, 1.8))
    b.append(t(cx + 36, 77.8, lugar, 13.5, 500, SUAVE))

    # titular
    b.append(t(P, 170, "SOFTWARE DEVELOPER  ·  FULL STACK WEB & MOBILE", 12.5, 600, ACENTO, ls=2))
    tam = 58
    lineas = [
        [seg("Construyo software", 800, BLANCO, "h")],
        [seg("seguro, escalable", 800, BLANCO, "h")],
        [seg("y ", 800, BLANCO, "h"), seg("eficiente.", 400, ACENTO, "s", round(tam * 1.18, 1))],
    ]
    for i, ln in enumerate(lineas):
        b.append(rica(P, 232 + i * 62, ln, tam))
    print("  ancho titular:", max(round(ancho(ln, tam)) for ln in lineas))
    seg_p = [
        seg("Desarrollador "),
        seg("Full Stack web y móvil", 600, SUAVE),
        seg(" y estudiante de Desarrollo de Software en el "),
        seg("ITLA", 600, SUAVE),
        seg("."),
    ]
    txt, _ = parrafo(P, 404, seg_p, 17.5, 500, 28)
    b.append(txt)

    # cuadrícula de logos
    lado, gap = 88, 14
    gx = W - P - (3 * lado + 2 * gap)
    gy = 140
    for i, (slug, color) in enumerate(DESTACADOS):
        x = gx + (i % 3) * (lado + gap)
        y = gy + (i // 3) * (lado + gap)
        b.append(
            f'<g class="tl" style="animation-delay:{0.15 + i * 0.07:.2f}s">'
            + vidrio(x, y, lado, lado, rx=22)
            + logo(slug, x + (lado - 38) / 2, y + (lado - 38) / 2, 38, color)
            + "</g>"
        )
    css = (
        ".tl{animation:sube .8s cubic-bezier(.2,.7,.2,1) both}"
        "@keyframes sube{from{opacity:0;transform:translateY(12px)}}"
    )
    orbes = [("o1", 840, 30, 380, "ob"), ("o2", 990, 480, 300, "oc"), ("o3", 120, 540, 320, "ov")]
    alt = (
        "José Junior Durán Contreras — Software Developer Full Stack (web y móvil) en República Dominicana. "
        "Construyo software seguro, escalable y eficiente. Stack principal: TypeScript, React, Next.js, Node.js, "
        "Python, PostgreSQL, Tailwind CSS, Docker y Git."
    )
    guardar("banner.svg", marco(W, H, "".join(b), alt, orbes, css))


def sobre_mi():
    W = 1000
    b = []
    y = 104
    b.append(titulo(P, y, [("Quién ", "h"), ("soy", "s")]))
    y += 48
    segs = [
        seg("Soy "),
        seg("José Junior Durán Contreras", 600, BLANCO),
        seg(", desarrollador de software "),
        seg("Full Stack web y móvil", 600, BLANCO),
        seg(" de "),
        seg("República Dominicana", 600, BLANCO),
        seg(". Me enfoco en construir soluciones seguras, escalables y eficientes. Actualmente estudio Desarrollo de Software en el "),
        seg("ITLA (Instituto Tecnológico de Las Américas)", 600, BLANCO),
        seg(", donde fortalezco mis bases en arquitectura, buenas prácticas y seguridad."),
    ]
    txt, y = parrafo(P, y, segs, 18.5, W - 2 * P, 31)
    b.append(txt)

    y += 52
    b.append(titulo(P, y, [("Qué ", "h"), ("hago", "s")]))
    y += 34
    tarjetas = [
        ("monitor-smartphone", "Interfaces claras", "Pantallas web y móviles rápidas, accesibles y fáciles de entender desde el primer toque."),
        ("server", "Backend sólido", "APIs REST y modelos de datos con Node.js, Python y PostgreSQL que aguantan usuarios reales."),
        ("shield-check", "Seguridad primero", "Autenticación, permisos y datos protegidos desde el diseño. Me apasiona el hacking ético."),
        ("code-xml", "Código mantenible", "Principios SOLID, clean code y una arquitectura pensada para crecer sin romperse."),
    ]
    gap = 16
    cw = (W - 2 * P - gap) / 2
    ch = 140
    for i, (ic, tit, desc) in enumerate(tarjetas):
        x = P + (i % 2) * (cw + gap)
        yy = y + (i // 2) * (ch + gap)
        b.append(vidrio(x, yy, cw, ch))
        b.append(
            f'<rect x="{x + 24:g}" y="{yy + 26:g}" width="46" height="46" rx="13" '
            'fill="#4F8DFF" fill-opacity=".12" stroke="#8EC5FF" stroke-opacity=".28"/>'
        )
        b.append(icono(ic, x + 36, yy + 38, 22))
        b.append(t(x + 90, yy + 47, tit, 18.5, 600, BLANCO))
        d, _ = parrafo(x + 90, yy + 75, [seg(desc, 400, CUERPO)], 15, cw - 90 - 24, 22.5)
        b.append(d)
    y += 2 * ch + gap
    H = int(y + 56)
    orbes = [("o1", 900, 60, 360, "ob"), ("o2", 60, H - 40, 340, "oc"), ("o3", 980, H - 80, 280, "ov")]
    alt = (
        "Quién soy: José Junior Durán Contreras, desarrollador Full Stack web y móvil de República Dominicana, "
        "estudiante de Desarrollo de Software en el ITLA. Qué hago: interfaces claras, backend sólido, "
        "seguridad primero y código mantenible."
    )
    guardar("sobre-mi.svg", marco(W, H, "".join(b), alt, orbes))


def vision():
    W = 1000
    b = []
    y = 104
    b.append(titulo(P, y, [("Mi ", "h"), ("visión", "s")]))
    cx, cy, cwid = P, y + 36, W - 2 * P
    q_tam = 46
    frases = ["La simplicidad es la máxima", "sofisticación."]
    qx = cx + 56
    qw = max(medir(f, q_tam, 400, "s") for f in frases)
    qy = cy + 124
    sub = [seg("El código no solo debe funcionar: debe ser "), seg("legible, eficiente y escalable.", 600, BLANCO)]
    sub_w = max(qw, 430)
    nx = qx + sub_w + 64
    nota_w = cx + cwid - 44 - nx
    print(f"  visión: frase {qw:.0f}px, nota {nota_w:.0f}px")
    sub_txt, sub_fin = parrafo(qx, qy + 100, sub, 18, sub_w, 28)
    nota = [seg("Aplico principios SOLID y clean code, pienso en la seguridad desde el primer día y siempre estoy aprendiendo nuevas tecnologías.", 400, CUERPO)]
    nota_txt, nota_fin = parrafo(nx, qy + 40, nota, 15, nota_w, 24)
    chei = max(sub_fin, nota_fin) - 28 + 52 - cy
    b.append(vidrio(cx, cy, cwid, chei, rx=22))
    b.append(t(cx + 46, cy + 142, "“", 140, 400, ACENTO, fam="s", extra=' opacity=".85"'))
    for i, f in enumerate(frases):
        b.append(t(qx, qy + i * 52, f, q_tam, 400, BLANCO, fam="s"))
    b.append(sub_txt)
    b.append(f'<path d="M{nx - 32:g} {qy - 34:g}V{cy + chei - 40:g}" stroke="#fff" stroke-opacity=".1"/>')
    b.append(nota_txt)
    H = int(cy + chei + 56)
    orbes = [("o1", 760, 260, 360, "ob"), ("o2", 120, 80, 260, "oc"), ("o3", 980, 40, 260, "ov")]
    alt = (
        "Mi visión: “La simplicidad es la máxima sofisticación.” El código no solo debe funcionar: "
        "debe ser legible, eficiente y escalable."
    )
    guardar("vision.svg", marco(W, H, "".join(b), alt, orbes))


STACK = [
    ("code-xml", "Lenguajes", [
        ("Python", "python", "#FFD43B"), ("JavaScript", "javascript", "#F7DF1E"), ("TypeScript", "typescript", "#4E9BEA"),
        ("C++", "cplusplus", "#6FA3D9"), ("C#", "csharp", "#A779E9"), ("SQL", "lu:database", "#F29111"),
        ("Bash", "gnubash", "#6CC24A")]),
    ("app-window", "Frontend", [
        ("React", "react", "#61DAFB"), ("Next.js", "nextdotjs", BLANCO), ("HTML5", "html5", "#F06529"),
        ("CSS3", "css3", "#4B8BF5"), ("Tailwind CSS", "tailwindcss", "#38BDF8"), ("Bootstrap", "bootstrap", "#9B6CF0"),
        ("Sass", "sass", "#E07CAB")]),
    ("server", "Backend y APIs", [
        ("Node.js", "nodedotjs", "#6CC24A"), ("Express", "express", BLANCO), ("Flask", "flask", BLANCO),
        ("FastAPI", "fastapi", "#05B39E"), ("REST APIs", "lu:arrow-left-right", "#5AA2FF")]),
    ("database", "Bases de datos", [
        ("PostgreSQL", "postgresql", "#7FA3F5"), ("MySQL", "mysql", "#5FA3D6"), ("MongoDB", "mongodb", "#4DB33D"),
        ("SQLite", "sqlite", "#44A8E0")]),
    ("cloud", "DevOps y Cloud", [
        ("Docker", "docker", "#2496ED"), ("AWS", "amazonwebservices", "#FF9900"), ("Azure", "microsoftazure", "#3A9BEA"),
        ("Google Cloud", "googlecloud", "#5C9DF5"), ("GitHub Actions", "githubactions", "#4A9EFF"),
        ("Linux", "linux", "#FCC624"), ("Nginx", "nginx", "#22B05A"), ("Vercel", "vercel", BLANCO)]),
    ("shield-check", "Ciberseguridad", [
        ("Kali Linux", "kalilinux", "#4C8EF5"), ("Wireshark", "wireshark", "#3C9AD0"), ("Burp Suite", "burpsuite", "#FF6633"),
        ("Metasploit", "metasploit", "#3BA9E0")]),
    ("wrench", "Herramientas", [
        ("Git", "git", "#F05032"), ("GitHub", "github", BLANCO), ("VS Code", "visualstudiocode", "#3BA2F0"),
        ("Postman", "postman", "#FF6C37"), ("Figma", "figma", "#A259FF"), ("npm", "npm", "#E0484F")]),
]


def stack():
    W = 1000
    b = []
    y = 104
    b.append(titulo(P, y, [("Mis ", "h"), ("herramientas", "s")]))
    y += 36
    top = y
    col = 214
    x0 = P + col + 20
    xmax = W - P - 20
    filas = []

    def ancho_chip(texto):
        return 12 + 18 + 9 + medir(texto, 14, 500) + 14

    for ic, nombre, items in STACK:
        lineas, x = [[]], x0
        for item in items:
            w = ancho_chip(item[0])
            if lineas[-1] and x + w > xmax:
                lineas.append([])
                x = x0
            lineas[-1].append(item)
            x += w + 8
        # repartir parejo entre las líneas (4 + 3 en vez de 6 + 1) si cabe
        por_linea = -(-len(items) // len(lineas))
        parejas = [items[i : i + por_linea] for i in range(0, len(items), por_linea)]
        if len(parejas) == len(lineas) and all(
            sum(ancho_chip(it[0]) for it in ln) + 8 * (len(ln) - 1) <= xmax - x0 for ln in parejas
        ):
            lineas = parejas
        alto = 16 * 2 + len(lineas) * 38 + (len(lineas) - 1) * 8
        filas.append((ic, nombre, lineas, y, alto))
        y += alto
    alto_tabla = y - top
    b.append(vidrio(P, top, W - 2 * P, alto_tabla, rx=18, op=".035"))
    b.append(f'<path d="M{P + col} {top}v{alto_tabla}" stroke="#fff" stroke-opacity=".08"/>')
    for i, (ic, nombre, lineas, fy, alto) in enumerate(filas):
        if i:
            b.append(f'<path d="M{P} {fy}h{W - 2 * P}" stroke="#fff" stroke-opacity=".07"/>')
        mid = fy + alto / 2
        b.append(icono(ic, P + 24, mid - 9, 18, ACENTO, 1.8))
        b.append(t(P + 54, mid + 5.5, nombre, 16, 600, BLANCO))
        ly = fy + 16
        for linea in lineas:
            x = x0
            for texto, ref, color in linea:
                c, w = chip(x, ly, texto, ref, color)
                b.append(c)
                x += w + 8
            ly += 46
    H = int(y + 56)
    orbes = [("o1", 920, 80, 360, "ob"), ("o2", 80, H - 60, 320, "oc"), ("o3", 600, H + 40, 260, "ov")]
    alt = "Mis herramientas. " + ". ".join(f"{n}: " + ", ".join(i[0] for i in items) for _, n, items in STACK) + "."
    guardar("stack.svg", marco(W, H, "".join(b), alt, orbes))


def contacto():
    W, H = 1000, 300
    b = []
    b.append(titulo(P, 112, [("Construyamos", "h")], 56))
    b.append(titulo(P, 176, [("algo ", "h"), ("juntos.", "s")], 56))
    rx0 = 590
    seg_p = [
        seg("Mi bandeja de entrada está siempre abierta para "),
        seg("nuevas ideas, proyectos u oportunidades.", 600, BLANCO),
    ]
    d, yy = parrafo(rx0, 92, seg_p, 18, W - P - rx0, 29)
    b.append(d)
    pista = "Escríbeme por LinkedIn o por correo"
    b.append(t(rx0, yy + 16, pista, 14, 500, TENUE))
    ax = rx0 + medir(pista, 14, 500) + 8
    b.append(f'<g class="baja">{icono("arrow-down", ax, yy + 2, 16, ACENTO, 2)}</g>')
    b.append(f'<path d="M{P} {H - 60}h{W - 2 * P}" stroke="#fff" stroke-opacity=".08"/>')
    b.append(t(P, H - 30, "Software seguro, escalable y eficiente — desde República Dominicana.", 14, 400, TENUE))
    css = ".baja{animation:baja 1.6s ease-in-out infinite}@keyframes baja{50%{transform:translateY(4px)}}"
    orbes = [("o1", 900, 40, 340, "ob"), ("o2", 300, 360, 300, "oc"), ("o3", 1000, 300, 240, "ov")]
    alt = "Construyamos algo juntos. Mi bandeja de entrada está siempre abierta para nuevas ideas, proyectos u oportunidades."
    guardar("contacto.svg", marco(W, H, "".join(b), alt, orbes, css))


def tarjeta(nombre, etiqueta, valor, ficha, alt):
    W, H = 492, 112
    b = [ficha]
    b.append(t(90, 48, etiqueta, 12, 600, TENUE, ls=1.6))
    b.append(t(90, 75, valor, 18.5, 600, BLANCO))
    b.append(vidrio(W - 62, H / 2 - 18, 36, 36, rx=18, op=".06"))
    b.append(icono("arrow-up-right", W - 53, H / 2 - 9, 18, SUAVE, 1.8))
    orbes = [("o1", 430, 0, 220, "ob"), ("o2", 60, 140, 180, "oc")]
    guardar(nombre, marco(W, H, "".join(b), alt, orbes, rx=20, rejilla=False))


def boton(nombre, texto, ficha, alt):
    H = 44
    W = int(16 + 18 + 10 + medir(texto, 14.5, 600) + 10 + 14 + 16)
    b = [ficha(16, (H - 18) / 2)]
    b.append(t(44, H / 2 + 5.2, texto, 14.5, 600, BLANCO))
    b.append(icono("arrow-up-right", W - 30, (H - 14) / 2, 14, ACENTO, 2))
    guardar(nombre, marco(W, H, "".join(b), alt, [("o1", W, 0, 90, "ob")], rx=14, rejilla=False))


def main():
    os.makedirs(SALIDA, exist_ok=True)
    banner()
    sobre_mi()
    vision()
    stack()
    contacto()
    tarjeta(
        "linkedin.svg", "LINKEDIN", "José Junior Durán Contreras",
        '<rect x="24" y="32" width="48" height="48" rx="13" fill="#0A66C2"/>' + logo("linkedin", 36, 44, 24, "#FFFFFF"),
        "Abrir mi perfil de LinkedIn",
    )
    tarjeta(
        "correo.svg", "CORREO", "josejuniorduran13@gmail.com",
        '<rect x="24" y="32" width="48" height="48" rx="13" fill="#2F6BFF"/>' + icono("mail", 36, 44, 24, "#FFFFFF", 2),
        "Escribirme un correo a josejuniorduran13@gmail.com",
    )
    boton("boton-linkedin.svg", "LinkedIn", lambda x, y: logo("linkedin", x, y, 18, "#5AA2FF"), "LinkedIn")
    boton("boton-correo.svg", "Correo", lambda x, y: icono("mail", x, y, 18, "#5AA2FF", 2), "Correo")
    # fuentes para scripts/actividad.mjs (la tarjeta que se genera sola cada día)
    with open(os.path.join(AQUI, "fuentes.css"), "w", encoding="utf-8", newline="\n") as f:
        f.write(font_css({"h": CARACTERES, "b": CARACTERES, "s": CARACTERES}) + "\n")


if __name__ == "__main__":
    main()
