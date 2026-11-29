# Offline: assets-src/awm/awm.fbx -> assets/awm/awm.bin + awm.json (merged, centred, normals kept; the FBX textures are not shipped).
# Needs `pip install playwright` + a chromium, and `python3 -m http.server 8765` running in the repo root. Run from the repo root.
from playwright.sync_api import sync_playwright
import base64, json, struct
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=swiftshader","--enable-unsafe-swiftshader"])
    pg = b.new_page(); pg.goto("http://localhost:8765/index.html")
    r = pg.evaluate("""async()=>{
      const THREE = await import('/lib/three/three.module.js'); const {FBXLoader} = await import('/lib/three/addons/loaders/FBXLoader.js');
      const o = await new Promise((res,rej)=>new FBXLoader().load('/assets-src/awm/awm.fbx',res,undefined,rej));
      o.updateMatrixWorld(true);
      const P=[],N=[],I=[]; let base=0;
      o.traverse(m=>{ if(!m.isMesh) return; const g=m.geometry.clone(); g.applyMatrix4(m.matrixWorld);
        const pos=g.attributes.position.array, nor=g.attributes.normal.array;
        for(let i=0;i<pos.length;i++){P.push(pos[i]);N.push(nor[i]);}
        const idx=g.index?Array.from(g.index.array):Array.from({length:pos.length/3},(_,i)=>i);
        for(const k of idx) I.push(k+base); base+=pos.length/3; });
      return {P,N,I};
    }""")
    b.close()
P,N,I=r['P'],r['N'],r['I']
xs,ys,zs=P[0::3],P[1::3],P[2::3]
c=[(min(a)+max(a))/2 for a in (xs,ys,zs)]
L=max(zs)-min(zs)
for i in range(0,len(P),3): P[i]-=c[0]; P[i+1]-=c[1]; P[i+2]-=c[2]
bar_y=365-c[1]   # barrel height above the centre (scope001 mesh centre line)
blob=bytearray(); blob+=struct.pack(f'{len(P)}f',*P); n_off=len(blob); blob+=struct.pack(f'{len(N)}f',*N); i_off=len(blob)
wide=max(I)>65535; blob+=struct.pack(f'{len(I)}{"I" if wide else "H"}',*I)
meta=dict(vertices=len(P)//3,indices=len(I),wide=wide,pos=0,nrm=n_off,idx=i_off,length=L,muzzle=[0,bar_y,min(zs)-c[2]])
open('assets/awm/awm.bin','wb').write(blob); json.dump(meta,open('assets/awm/awm.json','w'),separators=(',',':'))
print(meta, len(blob),'bytes')
