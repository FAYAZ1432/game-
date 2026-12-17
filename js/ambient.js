// World-space ambient occlusion volumes ("dark zones").
// A section marks up to AMB_N soft boxes on its floor plan (world xz) whose indirect light (hemisphere
// fill + environment diffuse / specular, clearcoat and sheen) is scaled down. Dim aisles, unlit transept
// bays and storage alcoves stay genuinely dark, while every direct light still works: the hand-held
// flashlight, the exhibit spots and the alarm reveal them exactly as they would in a real building.
//
// Patched once into the built-in lit shaders (Standard / Physical / Lambert / Phong) before any program
// compiles. The zone table is ONE Float32Array shared by reference by every material's uniform
// (UniformsUtils.clone keeps typed arrays by reference), so updating it costs nothing per material.
//
// Zone layout, 3 x vec4:  [x0, x1, z0, z1]      box (world, x0 < x1, z0 < z1)
//                         [fx0, fx1, fz0, fz1]  inward feather of each edge (m): ~0 at a wall, metres where
//                                               the space opens onto a lit one (a gradual fall into the dark)
//                         [strength 0..1, 0, 0, 0]
import * as THREE from 'three';

export const AMB_N = 8;
const STRIDE = 12;
const DATA = new Float32Array(AMB_N * STRIDE);
const SAVE = new Float32Array(AMB_N * STRIDE);
const UNIFORM = { value: DATA };
const LIT = '#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG )';

let patched = false;
export function patchAmbient() {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk;
  C.common += `
${LIT}
	varying vec2 vAmbXZ;
#endif
`;
  C.worldpos_vertex += `
${LIT}
	{
		vec4 ambP = vec4( transformed, 1.0 );
		#ifdef USE_BATCHING
			ambP = batchingMatrix * ambP;
		#endif
		#ifdef USE_INSTANCING
			ambP = instanceMatrix * ambP;
		#endif
		vAmbXZ = ( modelMatrix * ambP ).xz;
	}
#endif
`;
  C.aomap_pars_fragment += `
${LIT}
	uniform vec4 uAmbZ[ ${AMB_N * 3} ];
	float ambField( vec2 p ) {
		float k = 1.0;
		for ( int i = 0; i < ${AMB_N}; i ++ ) {
			vec4 s = uAmbZ[ i * 3 + 2 ];
			if ( s.x == 0.0 ) continue;
			vec4 b = uAmbZ[ i * 3 ];
			vec4 f = uAmbZ[ i * 3 + 1 ];
			float fx = smoothstep( b.x, b.x + f.x, p.x ) * ( 1.0 - smoothstep( b.y - f.y, b.y, p.x ) );
			float fz = smoothstep( b.z, b.z + f.z, p.y ) * ( 1.0 - smoothstep( b.w - f.w, b.w, p.y ) );
			k *= 1.0 - s.x * fx * fz;
		}
		return k;
	}
#endif
`;
  C.aomap_fragment += `
${LIT}
	{
		float ambK = ambField( vAmbXZ );
		reflectedLight.indirectDiffuse *= ambK;
		reflectedLight.indirectSpecular *= ambK;
		#if defined( USE_CLEARCOAT )
			clearcoatSpecularIndirect *= ambK;
		#endif
		#if defined( USE_SHEEN )
			sheenSpecularIndirect *= ambK;
		#endif
	}
#endif
`;
  for (const k of ['standard', 'physical', 'lambert', 'phong']) THREE.ShaderLib[k].uniforms.uAmbZ = UNIFORM;
}

// zones: [{ x0, x1, z0, z1, k, f: [fx0, fx1, fz0, fz1] }] (world; the bounds are sorted here).
export function setZones(zones = []) {
  DATA.fill(0);
  zones.slice(0, AMB_N).forEach((z, i) => {
    const o = i * STRIDE, f = z.f || [0.1, 0.1, 0.1, 0.1];
    DATA[o] = Math.min(z.x0, z.x1); DATA[o + 1] = Math.max(z.x0, z.x1);
    DATA[o + 2] = Math.min(z.z0, z.z1); DATA[o + 3] = Math.max(z.z0, z.z1);
    for (let j = 0; j < 4; j++) DATA[o + 4 + j] = Math.max(0.02, f[j]);
    DATA[o + 8] = z.k;
  });
}

// The CCTV "infrared" picture sees through the dark: lift every zone for one render, then restore.
export function suspendZones() { SAVE.set(DATA); for (let i = 0; i < AMB_N; i++) DATA[i * STRIDE + 8] = 0; }
export function resumeZones() { DATA.set(SAVE); }

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// CPU mirror of ambField (the first-person hands live in their own scene and are dimmed with it).
export function ambientAt(x, z) {
  let k = 1;
  for (let i = 0; i < AMB_N; i++) {
    const o = i * STRIDE, s = DATA[o + 8];
    if (s === 0) continue;
    const fx = ss(DATA[o], DATA[o] + DATA[o + 4], x) * (1 - ss(DATA[o + 1] - DATA[o + 5], DATA[o + 1], x));
    const fz = ss(DATA[o + 2], DATA[o + 2] + DATA[o + 6], z) * (1 - ss(DATA[o + 3] - DATA[o + 7], DATA[o + 3], z));
    k *= 1 - s * fx * fz;
  }
  return k;
}
