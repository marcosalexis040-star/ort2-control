// Pierna de la paciente dentro de ORT2: pie anatomico (assets/pie.obj, CC0, OpenGameArt) + pantorrilla.
// Marco de la ortesis (mm): +X hacia la planta, +Y hacia los dedos, eje del tobillo = Z por el origen.
// Medidas de la talla S (ORT2_variables): pie de 200 mm, eje a 51 mm de la planta, talon a 50 mm del eje,
// pantorrilla de 91 mm de diametro con centro 9 mm detras del eje.
// El pie se dobla en el tobillo: cada vertice mezcla la postura del pie y la de la pierna segun su altura.
import * as THREE from "three";

const MEDIDAS = { L_pie: 200, altura_eje: 51, talon_eje: 50, D_pierna: 91, desfase: 9 };

function leerOBJ(texto) {
  const v = [], caras = [];
  for (const linea of texto.split(/\r?\n/)) {
    const p = linea.trim().split(/\s+/);
    if (p[0] === "v") v.push(p.slice(1, 4).map(Number));
    else if (p[0] === "f") caras.push(p.slice(1).map((t) => parseInt(t, 10)).map((i) => (i < 0 ? v.length + i : i - 1)));
  }
  return { v, caras };
}

export async function crearPierna(escena, url = "assets/pie.obj") {
  const { v, caras } = leerOBJ(await (await fetch(url)).text());
  // el modelo viene de pie (Y arriba, talon en -Z, dedos en +Z); se acuesta en la ortesis
  const ys = v.map((p) => p[1]), zs = v.map((p) => p[2]);
  const zTalon = Math.min(...zs), largo = Math.max(...zs) - zTalon, ySuelo = Math.min(...ys);
  const s = MEDIDAS.L_pie / largo;
  const xc = v.filter((p) => p[1] > Math.max(...ys) - 0.3).reduce((a, p) => a + p[0], 0) / v.filter((p) => p[1] > Math.max(...ys) - 0.3).length;
  const base = v.map(([x, y, z]) => new THREE.Vector3(
    MEDIDAS.altura_eje - s * (y - ySuelo),        // altura sobre la planta -> hacia la rodilla (-X)
    -MEDIDAS.talon_eje + s * (z - zTalon),        // del talon a los dedos -> +Y
    s * (x - xc),                                 // ancho -> Z
  ));
  // peso de la pierna: 0 en el pie (sigue a la plataforma), 1 arriba del tobillo (queda fija)
  const peso = base.map((p) => THREE.MathUtils.smoothstep(-p.x, -6, 22));

  const idx = [];
  for (const c of caras) for (let k = 1; k + 1 < c.length; k++) idx.push(c[0], c[k], c[k + 1]);
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(base.length * 3);
  base.forEach((p, i) => p.toArray(pos, i * 3));
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const piel = new THREE.MeshPhysicalMaterial({ color: 0xe9b48f, roughness: 0.55, sheen: 0.6, sheenColor: 0xffd2b8,
                                                side: THREE.DoubleSide });
  const pie = new THREE.Mesh(geo, piel);
  pie.name = "pie_paciente";

  // pantorrilla: superficie de revolucion a lo largo de -X, del tobillo a la rodilla
  const r0 = Math.max(...base.filter((p, i) => peso[i] > 0.99).map((p) => Math.hypot(p.y + MEDIDAS.desfase, p.z))) * 0.92;
  const perfil = [[r0 * 0.9, 0], [r0, 25], [MEDIDAS.D_pierna * 0.36, 70], [MEDIDAS.D_pierna * 0.47, 130], [MEDIDAS.D_pierna * 0.5, 175],
                  [MEDIDAS.D_pierna * 0.49, 205], [MEDIDAS.D_pierna * 0.42, 222], [0, 226]].map(([r, l]) => new THREE.Vector2(r, l));
  const lathe = new THREE.LatheGeometry(perfil, 40);
  lathe.rotateZ(Math.PI / 2);                                   // eje del torno (Y) -> -X
  const xIni = Math.min(...base.map((p) => p.x)) + 18;         // se mete un poco en el modelo para ocultar la union
  lathe.translate(xIni, -MEDIDAS.desfase, 0);
  const pantorrilla = new THREE.Mesh(lathe, piel);
  pantorrilla.name = "pantorrilla_paciente";

  const grupo = new THREE.Group();
  grupo.name = "pierna";
  grupo.add(pie, pantorrilla);
  escena.add(grupo);

  const tmp = new THREE.Vector3();
  return {
    grupo,
    actualizar(matrizPie) {   // matrizPie: postura del grupo "pie" de la ortesis
      for (let i = 0; i < base.length; i++) {
        tmp.copy(base[i]).applyMatrix4(matrizPie).lerp(base[i], peso[i]);
        tmp.toArray(pos, i * 3);
      }
      geo.attributes.position.needsUpdate = true;
      geo.computeVertexNormals();
    },
  };
}
