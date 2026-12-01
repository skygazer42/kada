// Deferred source only. Do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { feishuSemanticParts } from '../src/ports/feishu-semantic-parts.js';

test('ordinary source text is retained in order without splitting a grapheme',()=>{
  const source='原段落 '+('👩🏽‍💻 下一项内容 '.repeat(420))+'\n结束。',parts=feishuSemanticParts(source,2200);
  assert.equal(parts.join(''),source);assert(parts.every(part=>part.length<=2200));assert(parts.slice(0,-1).every(part=>!/[\ud800-\udbff]$/.test(part)));
});

test('long fenced code keeps whole lines with a fence around each independent part',()=>{
  const open='```text\n',close='```\n',body=Array.from({length:200},(_,index)=>'line '+index+' | literal table text\n').join('');
  const parts=feishuSemanticParts(open+body+close,2200);
  assert(parts.length>1);assert(parts.every(part=>part.length<=2200&&part.startsWith(open)&&part.endsWith(close)));
  assert.equal(parts.map(part=>part.slice(open.length,-close.length)).join(''),body);
});

test('oversized tables split only between source rows and repeat the complete header',()=>{
  const head='| 编号 | 原值 |\n| --- | --- |\n',rows=Array.from({length:210},(_,index)=>'| '+index+' | 原内容 '+index+' |\n'),parts=feishuSemanticParts(head+rows.join(''),2200);
  assert(parts.length>1);assert(parts.every(part=>part.length<=2200&&part.startsWith(head)));
  assert.equal(parts.map(part=>part.slice(head.length)).join(''),rows.join(''));
  assert.throws(()=>feishuSemanticParts(head+'| 1 | '+('x'.repeat(2500))+' |\n',2200));
});
