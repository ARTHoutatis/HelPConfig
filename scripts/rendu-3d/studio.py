# Studio 3D de HelPConfig : charge les scènes du site et les éclaire (Blender Cycles).
import bpy, json, base64, math, tempfile, numpy as np
import sys, os
ICI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, ICI)
TRAVAIL = os.environ.get('HC_RENDU', os.path.join(ICI, 'travail'))   # images brutes, à ne pas publier
RACINE = os.path.dirname(os.path.dirname(ICI))
from mathutils import Matrix, Vector
C = Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))   # y vers le haut -> z vers le haut
BG=(0.0021,0.0033,0.0080)  # presque noir bleuté (linéaire)
def reset(w=1440,h=900,spp=48):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene; s.render.engine='CYCLES'; c=s.cycles
    c.device='CPU'; c.samples=spp; c.use_adaptive_sampling=True; c.adaptive_threshold=0.03
    c.use_denoising=True; c.denoiser='OPENIMAGEDENOISE'; c.max_bounces=6; c.diffuse_bounces=2; c.glossy_bounces=3; c.transparent_max_bounces=12; c.transmission_bounces=4
    c.caustics_reflective=False; c.caustics_refractive=False; c.sample_clamp_indirect=4
    s.render.resolution_x=w; s.render.resolution_y=h; s.render.use_persistent_data=True
    s.view_settings.view_transform='AgX'; s.view_settings.look='AgX - Medium High Contrast'
    s.render.image_settings.file_format='PNG'
    wd=bpy.data.worlds.new('w'); s.world=wd; wd.use_nodes=True
    wd.node_tree.nodes['Background'].inputs[0].default_value=(*BG,1); wd.node_tree.nodes['Background'].inputs[1].default_value=1
    return s
MATS={}
def material(kind,rough,metal,tex=None,transparent=False):
    k=(kind,round(rough,2),round(metal,2),tex and hash(tex),transparent)
    if k in MATS and MATS[k].users>=0: return MATS[k]
    m=bpy.data.materials.new(kind); m.use_nodes=True; n=m.node_tree; nd=n.nodes; b=nd['Principled BSDF']; L=n.links
    b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    col=None
    if kind!='label':
        a=nd.new('ShaderNodeVertexColor'); a.layer_name='Col'; col=a.outputs[0]
    if tex:
        p=os.path.join(tempfile.gettempdir(),'tex_%x.png'%(hash(tex)&0xffffffff)); open(p,'wb').write(base64.b64decode(tex.split(',')[1]))
        i=nd.new('ShaderNodeTexImage'); i.image=bpy.data.images.load(p)
        if col:
            mx=nd.new('ShaderNodeMix'); mx.data_type='RGBA'; mx.blend_type='MULTIPLY'; mx.inputs[0].default_value=1
            L.new(col,mx.inputs[6]); L.new(i.outputs[0],mx.inputs[7]); g=nd.new('ShaderNodeBrightContrast'); g.inputs[1].default_value=.0
            L.new(mx.outputs[2],g.inputs[0]); col=g.outputs[0]
        else:
            col=i.outputs[0]
            if transparent: L.new(i.outputs[1],b.inputs['Alpha'])
    if kind=='glow':
        e=nd.new('ShaderNodeEmission'); L.new(col,e.inputs[0]); e.name='E'; e.inputs[1].default_value=0
        mix=nd.new('ShaderNodeAddShader'); L.new(col,b.inputs['Base Color']); L.new(b.outputs[0],mix.inputs[0]); L.new(e.outputs[0],mix.inputs[1]); L.new(mix.outputs[0],nd['Material Output'].inputs[0])
    elif kind=='verre':
        nd.remove(b); t=nd.new('ShaderNodeBsdfTransparent'); t.inputs[0].default_value=(.82,.88,.95,1); g=nd.new('ShaderNodeBsdfGlossy'); g.inputs[1].default_value=.03
        f=nd.new('ShaderNodeFresnel'); f.inputs[0].default_value=1.35; mix=nd.new('ShaderNodeMixShader'); L.new(f.outputs[0],mix.inputs[0]); L.new(t.outputs[0],mix.inputs[1]); L.new(g.outputs[0],mix.inputs[2]); L.new(mix.outputs[0],nd['Material Output'].inputs[0])
    else:
        L.new(col,b.inputs['Base Color'])
        if kind in('satin','pcb'): b.inputs['Coat Weight'].default_value=.25; b.inputs['Coat Roughness'].default_value=.2
    MATS[k]=m; return m
def f32(s,k): return np.frombuffer(base64.b64decode(s),dtype=np.float32).reshape(-1,k)
def load(name,skip_labels=False):
    """Renvoie { couche: objet vide parent }, [ventilateurs]"""
    MATS.clear()
    data=json.load(open(os.path.join(TRAVAIL,name+'.json'))); layers={}; spin=[]
    for i,o in enumerate(data):
        if o['layer'] not in layers:
            e=bpy.data.objects.new('L_'+o['layer'],None); bpy.context.scene.collection.objects.link(e); layers[o['layer']]=e
        P=f32(o['p'],3).copy(); N=f32(o['nn'],3); n=len(P)
        label=o['ro']==2.5 or not o.get('c')
        decal=o['ro']==2
        if label and skip_labels: continue
        if decal: P+=N*0.0012
        if label: P+=N*0.0025
        me=bpy.data.meshes.new('m%d'%i); me.vertices.add(n); me.vertices.foreach_set('co',P.ravel()); me.loops.add(n); me.loops.foreach_set('vertex_index',np.arange(n)); me.polygons.add(n//3); me.polygons.foreach_set('loop_start',np.arange(0,n,3))
        me.polygons.foreach_set('use_smooth',np.ones(n//3,bool)); me.update()
        me.normals_split_custom_set_from_vertices(N.tolist())
        if o.get('c'):
            col=np.ones((n,4),np.float32); col[:,:3]=f32(o['c'],3); a=me.attributes.new('Col','FLOAT_COLOR','CORNER'); a.data.foreach_set('color',col.ravel())
        if o.get('u'):
            u=me.uv_layers.new(name='UV'); u.data.foreach_set('uv',f32(o['u'],2).ravel())
        r,mt=o['rough'],o['metal']
        kind='label' if label else 'verre' if o['ro']==4 else 'pcb' if o['tex'] else 'glow' if (abs(r-.5)<.001 and mt==0) else 'decal' if decal else 'metal' if mt>.5 else 'satin' if r<.6 else 'mat'
        me.materials.append(material(kind,max(.12,r*.8) if mt>.5 else r,mt,o['tex'] if (label or kind=='pcb') else None,label and o['transparent']))
        ob=bpy.data.objects.new('o%d_%s'%(i,kind),me); bpy.context.scene.collection.objects.link(ob)
        M=C@Matrix([o['matrix'][k::4] for k in range(4)]); ob.parent=layers[o['layer']]; ob.matrix_basis=M
        ob['part']=o['part'] or ''; ob['layer']=o['layer']
        if (np.abs(np.array(o['matrix']).reshape(4,4)-np.eye(4)).max()>1e-4): spin.append((ob,M.copy()))
    return layers,spin
def v(x,y,z): return Vector((x,-z,y))
def area(name,pos,look,size,energy,color=(1,1,1),size_y=None,cam=False):
    l=bpy.data.lights.new(name,'AREA'); l.energy=energy; l.color=color; l.size=size
    if size_y: l.shape='RECTANGLE'; l.size_y=size_y
    o=bpy.data.objects.new(name,l); bpy.context.scene.collection.objects.link(o); o.location=v(*pos); o.rotation_euler=(v(*look)-v(*pos)).to_track_quat('-Z','Y').to_euler(); o.visible_camera=cam
    return o
def floor(y,rough=.22,col=(.006,.009,.018)):
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,y)); o=bpy.context.object; m=bpy.data.materials.new('sol'); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(*col,1); b.inputs['Roughness'].default_value=rough; b.inputs['Specular IOR Level'].default_value=.45; o.data.materials.append(m); return o
def camera(pos,look,fov=30,roll=0):
    s=bpy.context.scene
    if not s.camera:
        c=bpy.data.cameras.new('cam'); o=bpy.data.objects.new('cam',c); s.collection.objects.link(o); s.camera=o
    o=s.camera; o.data.angle=math.radians(fov); o.location=v(*pos); o.rotation_euler=(v(*look)-v(*pos)).to_track_quat('-Z','Y').to_euler(); return o
def glow(k):
    for m in MATS.values():
        e=m.node_tree.nodes.get('E')
        if e: e.inputs[1].default_value=k
def render(path,exposure=0):
    s=bpy.context.scene; s.view_settings.exposure=exposure; s.render.filepath=path; bpy.ops.render.render(write_still=True)
