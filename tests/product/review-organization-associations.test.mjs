import assert from 'node:assert/strict';
import test from 'node:test';
import { organizationAssociations } from '../../desktop/renderer/src/review-organization-associations.ts';
import { acceptSuggestions, suggestedRows } from '../../desktop/renderer/src/review-suggestions.ts';

// Pure state-matrix fixtures; the window test separately exercises actual
// source-bound Main snapshots, effective journal records and durable writes.
const row = (rowId, variant, text='星澜') => ({ rowId, documentId:'doc', categoryId:'organization',
  entityId:'entity-1', variant, text, conflictIds:[], verified:true, suggestedToken:'【企业1】' });
function fixture() {
 const rows=[row('full','org-legal-form','星澜科技有限公司'),row('a','org-declared-alias'),row('b','org-declared-alias')];
 return {listing:{rows},decision:{records:[],entries:rows.map(r=>({rowId:r.rowId,documentId:r.documentId,
  entityId:r.entityId,state:r.rowId==='full'?'edit':'undecided',token:r.rowId==='full'?'【企业99】':null}))}};
}
const derive = ({listing,decision})=>organizationAssociations(listing,decision);

test('current effective full-name token is suggested only to pending declared aliases; no mutation or grant',()=>{
 const f=fixture(),before=structuredClone(f);
 const result=derive(f);
 assert.equal(result.get('a').token,'【企业99】');assert.equal(result.get('a').sourceRowId,'full');
 assert.deepEqual(f,before);
 for(const state of ['edit','confirm','keep']){
  const copy=structuredClone(f);copy.decision.entries[1].state=state;copy.decision.entries[1].token='【独立企业8】';
  assert.equal(derive(copy).has('a'),false);assert.equal(derive(copy).get('b').token,'【企业99】');
 }
 f.decision.entries[0].token='【企业77】';assert.equal(derive(f).get('b').token,'【企业77】');
 f.decision.entries[0].state='confirm';f.decision.entries[0].token='【企业1】';
 assert.equal(derive(f).get('b').token,'【企业1】');
 for(const state of ['undecided','keep']){f.decision.entries[0].state=state;assert.equal(derive(f).size,0);}
});

test('ambiguous names/tokens, unresolved groups, absent declaration, foreign case and unplaced aliases abstain',()=>{
 const mutations=[
  f=>f.listing.rows.push(row('other','org-legal-form','另一科技有限公司')),
  f=>{f.listing.rows.push(row('other','org-legal-form','星澜科技有限公司'));f.decision.entries.push({...f.decision.entries[0],rowId:'other',token:'【企业88】'});},
  f=>{f.listing.rows[1].conflictIds=['conflict'];},
  f=>{f.listing.rows[1].verified=false;},
  f=>{for(const r of f.listing.rows.slice(1))r.variant='org-legal-form';},
  f=>{f.decision.entries[0].entityId='foreign-case-entity';},
  f=>{f.decision.entries[0].documentId='foreign-case-doc';},
  f=>{for(const r of f.listing.rows.slice(1))r.entityId=null;},
  f=>{for(const e of f.decision.entries)e.state='undecided';},
 ];
 for(const mutate of mutations){const f=fixture();mutate(f);assert.equal(derive(f).size,0);}
});

test('a newly presented pending row derives a suggestion from the supplied view, not a decision record',()=>{
 const f=fixture();f.listing.rows.push(row('new','org-declared-alias'));
 f.decision.entries.push({...f.decision.entries[1],rowId:'new'});
 assert.equal(derive(f).get('new').token,'【企业99】');
 assert.equal(f.decision.entries.at(-1).state,'undecided');assert.equal(f.decision.records.length,0);
 assert.equal(derive(fixture()).get('a').token,'【企业99】');
 const other=fixture();other.decision.entries[0].state='undecided';assert.equal(derive(other).size,0);
});

test('explicit accept-all persists the displayed associated custom token via row-scoped edit, never raw confirm',async()=>{
 const f=fixture(),suggested=suggestedRows(f.listing,f.decision),writes=[];
 assert.ok(suggested.every(r=>r.suggestedToken==='【企业99】'));
 await acceptSuggestions(suggested,f.decision,{
  async plan(selection){assert.equal(selection.method,'token');assert.equal(selection.token,'【企业99】');
   return {unchangedCount:0,scopeDigest:'scope',affected:selection.values.map(rowId=>({rowId,stateBefore:'undecided',nextKind:'edit',nextToken:selection.token}))};},
  async apply(selection){writes.push(selection);return {records:[{digest:'committed'}]};},
 });
 assert.deepEqual(writes.flatMap(w=>w.values),['a','b']);
 // A stale/wrong actual token or an already decided target cannot be accepted.
 await assert.rejects(acceptSuggestions(suggested,f.decision,{
  async plan(selection){return {unchangedCount:0,affected:selection.values.map(rowId=>({rowId,stateBefore:'undecided',nextKind:'confirm',nextToken:'【企业1】'}))};},
  async apply(){assert.fail('must not write a changed plan');},
 }),/已变化/);
});
