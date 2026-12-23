// Writes a Roblox place as XML (.rbxlx), which Studio opens like any other place. It holds the scripts and a few settings;
// the airport, the tower and the lobby are built by the scripts when the game starts.
const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cdata = s => `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
/** What is not as in an empty place: nothing is left out far away, the light is Roblox's newest, and phones are held sideways. The numbers are those of the enums. */
const SETTINGS = {
  Workspace: ['<bool name="StreamingEnabled">false</bool>'],
  Lighting: ['<token name="Technology">5</token>', '<token name="LightingStyle">1</token>', '<bool name="PrioritizeLightingQuality">true</bool>'],
  StarterGui: ['<token name="ScreenOrientation">2</token>'],
};
const SERVICES = new Set(['Workspace', 'Lighting', 'StarterGui', 'ReplicatedStorage', 'ServerScriptService', 'StarterPlayer', 'StarterPlayerScripts']);

export function placeFile(scripts) {
  let n = 0; const id = () => `RBX${(++n).toString(16).toUpperCase().padStart(32, '0')}`;
  const tree = { children: new Map(Object.keys(SETTINGS).map(k => [k, { children: new Map() }])) };
  for (const s of scripts) { let at = tree; const parts = s.path.split('/'); parts.forEach((p, i) => { if (!at.children.has(p)) at.children.set(p, { children: new Map() }); at = at.children.get(p); if (i === parts.length - 1) at.script = s; }); }
  const item = (name, node, depth) => {
    const pad = '  '.repeat(depth), kind = node.script?.class ?? (SERVICES.has(name) ? name : 'Folder'), props = [`<string name="Name">${xml(name)}</string>`, ...depth === 1 && SETTINGS[name] || []]; if (node.script) props.push(`<ProtectedString name="Source">${cdata(node.script.source)}</ProtectedString>`);
    return `${pad}<Item class="${kind}" referent="${id()}">\n${pad}  <Properties>\n${props.map(p => `${pad}    ${p}`).join('\n')}\n${pad}  </Properties>\n${[...node.children].map(([k, v]) => item(k, v, depth + 1)).join('')}${pad}</Item>\n`;
  };
  return `<roblox version="4">\n${[...tree.children].map(([k, v]) => item(k, v, 1)).join('')}</roblox>\n`;
}
