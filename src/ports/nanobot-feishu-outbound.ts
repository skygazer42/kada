// Ported from HKUDS/nanobot@7379c99f71413bdf13bc6644d5a478fda6be990b (MIT).
// feishu/runtime.py:_detect_msg_format/_markdown_to_post/_build_card_elements/_split_headings/
// _parse_md_table/_strip_md_formatting/_split_elements_by_table_limit. Original source/license:
// third_party/nanobot/SOURCES.json. Native paired delivery owns attempts and unknown outcomes.
type Element=Record<string,unknown>;
export type FeishuOutgoing={type:'text'|'post'|'interactive';content:Record<string,unknown>};
const link=()=>/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g;
const tables=()=>/^([\t ]*\|.+\|[\t ]*\n[\t ]*\|[-:\s|]+\|[\t ]*\n(?:[\t ]*\|.+\|[\t ]*(?:\n|$))+)/gm;
function plain(text:string){return text.replace(/\*\*(.+?)\*\*/g,'$1').replace(/__(.+?)__/g,'$1').replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g,'$1').replace(/~~(.+?)~~/g,'$1');}
function protect(content:string){const code:string[]=[];return {code,text:content.replace(/```[\s\S]*?```/g,value=>{code.push(value);return '\u0000CODE'+(code.length-1)+'\u0000';})};}
function restore(elements:Element[],code:string[]){for(const element of elements)if(element.tag==='markdown'&&typeof element.content==='string')for(let index=0;index<code.length;index++)element.content=element.content.replaceAll('\u0000CODE'+index+'\u0000',code[index]!);return elements;}
function headings(content:string):Element[]{
  const protectedText=protect(content),elements:Element[]=[];let after=0;
  for(const match of protectedText.text.matchAll(/^(#{1,6})\s+(.+)$/gm)){
    const before=protectedText.text.slice(after,match.index).trim();if(before)elements.push({tag:'markdown',content:before});
    const title=plain(match[2]!.trim());elements.push({tag:'div',text:{tag:'lark_md',content:title?'**'+title+'**':''}});after=match.index+match[0].length;
  }
  const tail=protectedText.text.slice(after).trim();if(tail)elements.push({tag:'markdown',content:tail});
  return restore(elements.length?elements:[{tag:'markdown',content}],protectedText.code);
}
function table(content:string):Element|undefined{
  const lines=content.trim().split('\n').map(line=>line.trim()).filter(Boolean);if(lines.length<3)return;
  const cells=(line:string)=>line.replace(/^\|+|\|+$/g,'').split('|').map(cell=>plain(cell.trim()));
  const headers=cells(lines[0]!),rows=lines.slice(2).map(cells);
  return {tag:'table',page_size:rows.length+1,columns:headers.map((title,index)=>({tag:'column',name:'c'+index,display_name:title,width:'auto'})),rows:rows.map(row=>Object.fromEntries(headers.map((_,index)=>['c'+index,row[index]??''])))};
}
export function feishuCardElements(content:string):Element[]{
  const protectedText=protect(content),elements:Element[]=[];let after=0;
  for(const match of protectedText.text.matchAll(tables())){
    const before=protectedText.text.slice(after,match.index);if(before.trim())elements.push(...headings(before));
    elements.push(table(match[1]!)??{tag:'markdown',content:match[1]!});after=match.index+match[0].length;
  }
  const tail=protectedText.text.slice(after);if(tail.trim())elements.push(...headings(tail));
  return restore(elements.length?elements:[{tag:'markdown',content}],protectedText.code);
}
function post(content:string):Record<string,unknown>{return {zh_cn:{content:content.trim().split('\n').map(line=>{
  const elements:Element[]=[];let after=0;for(const match of line.matchAll(link())){const before=line.slice(after,match.index);if(before)elements.push({tag:'text',text:before});elements.push({tag:'a',text:match[1]!,href:match[2]!});after=match.index+match[0].length;}
  const tail=line.slice(after);if(tail)elements.push({tag:'text',text:tail});return elements.length?elements:[{tag:'text',text:''}];
})}};}
export function feishuOutgoing(content:string):FeishuOutgoing[]{
  const text=content.trim(),length=Array.from(text).length;
  const complex=/```|^\|.+\|.*\n\s*\|[-:\s|]+\||^#{1,6}\s+/m.test(text)||length>2000||/\*\*.+?\*\*|__.+?__|(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)|~~.+?~~/s.test(text)||/^\s*[-*+]\s+|^\s*\d+\.\s+/m.test(text);
  if(!complex)return [link().test(text)||length>200?{type:'post',content:post(content)}:{type:'text',content:{text}}];
  const groups:Element[][]=[];let current:Element[]=[],hasTable=false;
  for(const element of feishuCardElements(content)){if(element.tag==='table'){if(hasTable){groups.push(current);current=[];}hasTable=true;}current.push(element);}
  if(current.length)groups.push(current);
  return groups.map(elements=>({type:'interactive',content:{config:{wide_screen_mode:true},elements}}));
}
