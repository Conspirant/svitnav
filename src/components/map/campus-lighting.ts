import * as T from "three";

/** Reuse the opaque scene depth for contact shading. No second geometry pass. */
export function campusLighting(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) {
  if (!renderer.extensions.has("EXT_color_buffer_float") || renderer.capabilities.maxSamples < 2)
    return;
  const target = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    samples: 2,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  const quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        frame: { value: target.texture },
        depths: { value: target.depthTexture },
        projectionInverse: { value: camera.projectionMatrixInverse },
        pixel: { value: new T.Vector2() },
      },
      vertexShader: `
      varying vec2 screenUv;
      void main(){
        screenUv=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
      fragmentShader: `
      uniform sampler2D frame, depths;
      uniform mat4 projectionInverse;
      uniform vec2 pixel;
      varying vec2 screenUv;
      vec3 viewPoint(vec2 at){
        vec4 p=projectionInverse*vec4(at*2.-1.,texture2D(depths,at).r*2.-1.,1.);
        return p.xyz/p.w;
      }
      float contact(vec3 p) {
        // Choose the closest depth on each axis so silhouettes do not darken the sky.
        vec3 l=p-viewPoint(screenUv-vec2(pixel.x,0.));
        vec3 r=viewPoint(screenUv+vec2(pixel.x,0.))-p;
        vec3 b=p-viewPoint(screenUv-vec2(0.,pixel.y));
        vec3 t=viewPoint(screenUv+vec2(0.,pixel.y))-p;
        vec3 n=normalize(cross(abs(l.z)<abs(r.z)?l:r,abs(b.z)<abs(t.z)?b:t));
        float radius=clamp(.58/(-p.z*projectionInverse[1][1]*pixel.y),4.,68.);
        float shadow=0.;
        vec2 dir=vec2(.8,.6);
        for(int i=0;i<16;i++){
          float f=(float(i)+.5)/16.;
          vec2 offset=round(dir*(2.+f*f*radius))*pixel;
          vec3 d=viewPoint(screenUv+offset)-p;
          float dist=length(d);
          float blocked=max(0.,(dot(d,n)-.006)/max(.0001,dist)-.055);
          shadow+=blocked*(1.-smoothstep(.05,1.1,dist));
          dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
        }
        return 1.-min(.62,shadow*.143);
      }
      void main(){
        vec3 color=texture2D(frame,screenUv).rgb;
        vec3 p=viewPoint(screenUv);
        if(p.z > -75.) color*=contact(p);
        float edge=dot(screenUv-.5,screenUv-.5);
        color*=1.-edge*.33;
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
  );
  quad.frustumCulled = false;
  const screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const size = new T.Vector2();
  return {
    render(scene: T.Scene) {
      renderer.getDrawingBufferSize(size);
      if (!size.x || !size.y) return;
      target.setSize(size.x, size.y);
      quad.material.uniforms["pixel"].value.set(1 / size.x, 1 / size.y);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(quad, screen);
    },
    dispose() {
      target.dispose();
      quad.geometry.dispose();
      quad.material.dispose();
    },
  };
}
