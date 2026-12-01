// Original portable OpenMaus avatar/color/crop values rendered through existing owner pages.
// Source/changes: third_party/OpenMausBot/APPEARANCE-SOURCES.json.
export const assistantAppearanceUi=String.raw`
const appearanceColors={green:'#4d8b5f',blue:'#4b7dbb',red:'#b85b55',orange:'#c17f42',purple:'#8c6bb0',cyan:'#449eac',pink:'#c77b9f',yellow:'#b69d3e',teal:'#3e8f83',coral:'#d18474',silver:'#9ca3af',chrome:'#9ca3af'};
function appearancePreview(parent,appearance,name='助手'){
  const box=document.createElement('div');box.className='assistant-look';parent.append(box);
  if(!appearance){box.textContent='使用默认外观';return;}
  const badge=document.createElement('span');badge.className='assistant-avatar';badge.style.backgroundColor=appearanceColors[appearance.color]||'var(--muted)';box.append(badge);
  const avatar=appearance.avatar;
  if(avatar&&['image/png','image/jpeg','image/webp'].includes(avatar.mime)&&typeof avatar.data==='string'&&avatar.data.length<=87384&&/^[A-Za-z0-9+/]+={0,2}$/.test(avatar.data)){
    const image=document.createElement('img');image.alt=name+'的头像';image.width=56;image.height=56;image.style.objectFit='cover';image.style.borderRadius=avatar.crop==='circle'?'50%':avatar.crop==='rounded'?'12px':'0';image.src='data:'+avatar.mime+';base64,'+avatar.data;badge.append(image);
  }else badge.textContent=Array.from(name)[0]||'助';
  const label=document.createElement('span');label.textContent=appearance.color+[appearance.mascotExpression,appearance.mascotBody].filter(Boolean).map(value=>' · '+value).join('');box.append(label);
}
function appearanceDescription(value){if(!value)return '默认外观';return JSON.stringify({color:value.color,mascotExpression:value.mascotExpression,mascotBody:value.mascotBody,avatar:value.avatar?{mime:value.avatar.mime,crop:value.avatar.crop,encodedBytes:value.avatar.data.length}:null},null,2);}
`;
export const assistantAppearanceCss='.assistant-look{display:flex;align-items:center;gap:12px;margin:10px 0;overflow-wrap:anywhere}.assistant-avatar{display:inline-flex;align-items:center;justify-content:center;width:56px;height:56px;border-radius:50%;color:white;font-weight:650;flex-shrink:0}.assistant-avatar img{display:block}';
