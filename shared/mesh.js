// Reads the packed mesh files written by tools/build_bones.py and tools/build_anatomy.py.
export async function loadMeshes(gl, file) {
  const r = await fetch(new URL('../assets/' + file, import.meta.url)); if (!r.ok) throw new Error(file + ' ' + r.status);
  const ab = await r.arrayBuffer(), n = new DataView(ab).getUint32(0, true), base = 4 + n, out = {};
  for (const h of JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, n)))) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const put = (kind, view) => { gl.bindBuffer(kind, gl.createBuffer()); gl.bufferData(kind, view, gl.STATIC_DRAW); };
    put(gl.ARRAY_BUFFER, new Int16Array(ab, base + h.pos, h.verts * 3)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 0, 0);
    put(gl.ARRAY_BUFFER, new Int8Array(ab, base + h.nrm, h.verts * 4)); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 0, 0);
    put(gl.ELEMENT_ARRAY_BUFFER, new (h.wide ? Uint32Array : Uint16Array)(ab, base + h.idx, h.index));
    out[h.name] = { vao, count: h.index, type: h.wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, scale: h.scale };
  }
  gl.bindVertexArray(null);
  return out;
}
