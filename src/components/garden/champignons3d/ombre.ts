import * as THREE from "three"

/**
 * Ombre posée sur un sol transparent : la page reste visible sous le modèle. La hauteur
 * des surfaces au-dessus du sol donne à la fois l'ombre de contact, nette, et l'ombre
 * diffuse, plus large et décalée à l'opposé de la lumière.
 */
export function ombrePortee(rendu: THREE.WebGLRenderer, scene: THREE.Scene) {
  const COTE = 512
  const cible = () => new THREE.WebGLRenderTarget(COTE, COTE, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  const brut = cible(), tampon = cible(), ombre = cible()
  const base = { value: 0 }, echelle = { value: 1 }, centre = { value: new THREE.Vector2() }
  const silhouette = new THREE.ShaderMaterial({
    uniforms: { echelle, centre, base },
    side: THREE.DoubleSide,
    vertexShader: `
      uniform vec2 centre;
      uniform float echelle, base;
      varying float hauteur;
      void main(){
        vec3 p=(modelMatrix*vec4(position,1.)).xyz;
        hauteur=max(p.y-base,0.)/echelle;
        vec2 plan=(p.xz-centre)/echelle+vec2(.45,-.21)*hauteur;
        gl_Position=vec4(2.*plan.x,-2.*plan.y,hauteur,1.);
      }`,
    fragmentShader: `
      varying float hauteur;
      void main(){
        gl_FragColor=vec4(exp(-85.*hauteur),exp(-12.*hauteur),exp(-3.2*hauteur),1.);
      }`,
  })
  const flou = new THREE.ShaderMaterial({
    uniforms: { image: { value: null as THREE.Texture | null }, pas: { value: new THREE.Vector2() } },
    vertexShader: "varying vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `
      varying vec2 v;
      uniform vec2 pas;
      uniform sampler2D image;
      void main(){
        vec3 somme=vec3(0.);
        float poids=0.;
        for(int i=-7;i<=7;i++){
          float x=float(i);
          float coeff=exp(-x*x*.072);
          somme+=coeff*vec3(texture2D(image,v+x*pas*.563).r,
                            texture2D(image,v+x*pas*1.76).g,
                            texture2D(image,v+x*pas*4.74).b);
          poids+=coeff;
        }
        gl_FragColor=vec4(somme/poids,1.);
      }`,
  })
  const plan = new THREE.Scene(), carre = new THREE.PlaneGeometry(2, 2)
  plan.add(new THREE.Mesh(carre, flou))
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2)
  camera.position.z = 1
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { image: { value: ombre.texture } }, transparent: true, depthWrite: false,
    vertexShader: `varying vec2 v;
      void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 v;
      uniform sampler2D image;
      void main(){
        float ombre=dot(texture2D(image,v).rgb,vec3(.369,.215,.198));
        gl_FragColor=vec4(.134,.127,.072,ombre);
      }`,
  }))
  sol.renderOrder = -1
  sol.visible = false
  scene.add(sol)

  /** Refait l'ombre de ce qu'enferme `boite`. */
  function projeter(boite: THREE.Box3, appareil: THREE.Camera) {
    sol.visible = false
    const milieu = boite.getCenter(new THREE.Vector3()), { x, y, z } = boite.getSize(new THREE.Vector3())
    const long = Math.max(x, z, y), largeur = long * 1.94
    centre.value.set(milieu.x + 0.125 * y, milieu.z - 0.09 * y)
    echelle.value = largeur
    base.value = boite.min.y
    sol.position.set(centre.value.x, boite.min.y - long * 0.00023, centre.value.y)
    sol.scale.setScalar(largeur)
    const matiere = scene.overrideMaterial, ombres = rendu.shadowMap.enabled
    rendu.shadowMap.enabled = false
    scene.overrideMaterial = silhouette
    rendu.setRenderTarget(brut)
    rendu.render(scene, appareil)
    scene.overrideMaterial = matiere
    for (const [source, vers, u, v] of [[brut, tampon, 1, 0], [tampon, ombre, 0, 1]] as const) {
      flou.uniforms.image.value = source.texture
      flou.uniforms.pas.value.set(u / COTE, v / COTE)
      rendu.setRenderTarget(vers)
      rendu.render(plan, camera)
    }
    rendu.setRenderTarget(null)
    rendu.shadowMap.enabled = ombres
    sol.visible = true
  }

  function liberer() {
    for (const c of [brut, tampon, ombre]) c.dispose()
    for (const m of [silhouette, flou, sol.material]) m.dispose()
    carre.dispose()
    sol.geometry.dispose()
  }
  return { sol, projeter, liberer }
}
