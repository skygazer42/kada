// Adapted from Rakazo@e64d73292179c16b29e4282b4ce6255e6e05d8be markdown-split.ts/text-parts.ts (Apache-2.0)
// and retained nanobot@7379c99f71413bdf13bc6644d5a478fda6be990b fenced-code/table boundaries (MIT).
// Fixed sources and dependency adaptation: third_party/Rakazo/FEISHU-SPLIT-SOURCES.json.
type Block={type:'text';source:string}|{type:'code';source:string;open:string;body:string;close:string}|{type:'table';source:string;head:string;rows:string[]};
const characters=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const tableLine=(line:string)=>/^[\t ]*\|.+\|[\t ]*(?:\r?\n)?$/.test(line);
const tableDivider=(line:string)=>/^[\t ]*\|[-:\s|]+\|[\t ]*(?:\r?\n)?$/.test(line);
function fence(line:string){return /^ {0,3}(`{3,}|~{3,})[^\r\n]*(?:\r?\n)?$/.exec(line);}
function blocks(source:string):Block[]{
  const lines=source.match(/[^\n]*\n|[^\n]+$/g)??[],out:Block[]=[];let index=0;
  const tableAt=(index:number)=>tableLine(lines[index]??'')&&tableDivider(lines[index+1]??'')&&tableLine(lines[index+2]??'');
  while(index<lines.length){
    const opening=fence(lines[index]!);
    if(opening){
      const start=index++,marker=opening[1]!,closing=new RegExp('^ {0,3}'+marker[0]+'{'+marker.length+',}[\\t ]*(?:\\r?\\n)?$');
      while(index<lines.length&&!closing.test(lines[index]!))index++;
      const closed=index<lines.length,body=lines.slice(start+1,index).join('');if(closed)index++;
      out.push({type:'code',source:lines.slice(start,index).join(''),open:lines[start]!,body,close:closed?lines[index-1]!:marker});continue;
    }
    if(tableAt(index)){
      const start=index,head=lines[index++]!+lines[index++]!,rows:string[]=[];
      while(index<lines.length&&tableLine(lines[index]!))rows.push(lines[index++]!);
      out.push({type:'table',source:lines.slice(start,index).join(''),head,rows});continue;
    }
    const start=index++;
    while(index<lines.length&&!fence(lines[index]!)&&!tableAt(index)){if(!lines[index++]!.trim())break;}
    out.push({type:'text',source:lines.slice(start,index).join('')});
  }
  return out;
}

// Original breakBefore keeps whole characters and prefers a late newline or whitespace.
function breakBefore(value:string,maximum:number){
  const newline=value.lastIndexOf('\n',maximum-1);if(newline>=maximum/2)return newline+1;
  const whitespace=value.slice(0,maximum).search(/\s\S*$/);if(whitespace>=maximum/2)return whitespace+1;
  const boundary=characters.segment(value).containing(maximum)?.index??maximum;
  if(boundary<1)throw new Error('One source character exceeds the original Feishu message bound.');
  return boundary;
}
function textPieces(source:string,limit:number):string[]{
  const pieces:string[]=[];let remaining=source;
  while(remaining.length>limit){const cut=breakBefore(remaining,limit);pieces.push(remaining.slice(0,cut));remaining=remaining.slice(cut);}
  if(remaining)pieces.push(remaining);return pieces;
}
function splitCode(block:Extract<Block,{type:'code'}>,limit:number):string[]{
  if(block.source.length<=limit)return [block.source];
  const open=block.open.endsWith('\n')?block.open:block.open+'\n',capacity=limit-open.length-block.close.length-1;
  if(capacity<1)throw new Error('The original Feishu code fence or language header exceeds its message bound.');
  return textPieces(block.body,capacity).map(piece=>open+piece+(piece.endsWith('\n')?'':'\n')+block.close);
}
function splitTable(block:Extract<Block,{type:'table'}>,limit:number):string[]{
  if(block.source.length<=limit)return [block.source];
  const parts:string[]=[];let current=block.head;
  for(const row of block.rows){
    // shortcut: a single header plus row must fit; add a file-delivery branch if oversized single rows are required.
    if(block.head.length+row.length>limit)throw new Error('One original table header and row exceed the Feishu message bound; the original reply was retained without a partial send.');
    if(current.length+row.length>limit){parts.push(current);current=block.head;}
    current+=row;
  }
  if(current.length>block.head.length)parts.push(current);return parts;
}

/** Reopen oversized code fences and repeat table headers; original body characters/rows keep their order. */
export function feishuSemanticParts(source:string,limit:number):string[]{
  if(!Number.isSafeInteger(limit)||limit<64)throw new Error('Use the original finite Feishu message bound.');
  const parts:string[]=[];let current='';
  for(const block of blocks(source)){
    const pieces=block.type==='code'?splitCode(block,limit):block.type==='table'?splitTable(block,limit):textPieces(block.source,limit);
    for(const piece of pieces){if(current.length+piece.length>limit){if(current)parts.push(current);current='';}current+=piece;}
  }
  if(current.trim())parts.push(current);else if(current){if(!parts.length)return [];if(parts[parts.length-1]!.length+current.length>limit)throw new Error('Trailing source whitespace exceeds the Feishu message bound; the original reply was retained.');parts[parts.length-1]+=current;}
  if(parts.some(part=>!part.trim()))throw new Error('A source whitespace-only chunk cannot be delivered without changing the original reply.');
  return parts;
}
