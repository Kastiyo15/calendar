import { readFile, access } from 'node:fs/promises';

const roles = ['background','sidebar','surface','surface-raised','text','muted','accent','on-accent','secondary','border','control-border','hover','focus','selection','status-ready','status-error','status-pending','overlay','shadow'];
const hex = /^#[\da-f]{6}$/i;
const alphaHex = /^#[\da-f]{8}$/i;
const artworkRoles = ['workspace','header'];
const artworkFile = /^[a-z0-9][a-z0-9-]*\.(?:webp|jpg|png)$/;

export function validateTheme(theme) {
  const {default: id, presets} = theme;
  if (!presets || !Object.hasOwn(presets,id)) throw Error('Choose an available default theme.');
  for (const [key, p] of Object.entries(presets)) {
    if (!/^[a-z][a-z0-9-]*$/.test(key) || !p.name || !['dark','light'].includes(p.colorScheme)) throw Error('Invalid theme preset: '+key);
    if (p.artwork !== undefined && (!p.artwork || typeof p.artwork !== 'object' || Array.isArray(p.artwork) || Object.entries(p.artwork).some(([role,file])=>!artworkRoles.includes(role)||typeof file!=='string'||!artworkFile.test(file)))) throw Error('Invalid local theme artwork: '+key);
    if (!p.colors || Object.keys(p.colors).length !== roles.length || roles.some(r=>!((r==='overlay'||r==='shadow')?alphaHex:hex).test(p.colors[r]))) throw Error('Invalid theme tokens: '+key);
  }
  return theme;
}
export async function readTheme() {
  const theme=validateTheme(JSON.parse(await readFile('theme.json','utf8')));
  for(const preset of Object.values(theme.presets))for(const file of Object.values(preset.artwork??{}))await access('assets/'+file);
  return theme;
}
export function themeCss(theme) {
  const blocks = Object.entries(theme.presets).map(([id,p])=>{
    const selector = (id===theme.default ? '.ms-theme, ' : '')+'.ms-theme[data-theme="'+id+'"]';
    const artwork=artworkRoles.map(role=>'  --cal-'+role+'-art: '+(p.artwork?.[role]?'url("../assets/'+p.artwork[role]+'")':'none')+';').join('\n');
    return selector+' {\n  color-scheme: '+p.colorScheme+';\n'+Object.entries(p.colors).map(([k,v])=>'  --cal-'+k+': '+v+';').join('\n')+'\n'+artwork+'\n}\n';
  });
  return '/* Generated from theme.json. Run npm run build after editing. */\n'+blocks.join('\n')+
    '\n.ms-theme {\n'+
    Object.entries({bg:'background',surface:'surface',text:'text',muted:'muted',accent:'accent','on-accent':'on-accent',border:'border',overlay:'overlay'}).map(([k,v])=>'  --ms-'+k+': var(--cal-'+v+');').join('\n')+
    '\n  --ms-shadow: 0 12px 32px var(--cal-shadow);\n  --ms-radius: 9px;\n  --ms-control-size: 44px;\n}\n';
}
