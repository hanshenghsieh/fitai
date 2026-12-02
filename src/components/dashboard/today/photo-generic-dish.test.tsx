import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { resolvePortionContextFromLog } from '@/lib/nutrition/p0-common-foods/portion-context'
import { calculateHomeCookedMeal } from '@/lib/nutrition/home-cooked'
import { buildFoodLogFromManualPhotoCorrection } from '@/lib/nutrition/photo-manual-correction'
import { photoVegetables, photoVegetableContext } from '@/lib/nutrition/photo-generic-dish'
import { initialVegetablePortion, vegetablePortionPreview } from '@/lib/nutrition/photo-vegetable-portion'
import { buildDeferredPhotoLog, completePendingPhoto } from '@/lib/nutrition/pending-photo-log'
import { buildPhotoMatchSnapshot } from '@/lib/nutrition/photo-match-snapshot'
import { buildPhotoLogCommitFromAccuracy, photoAccuracyStateFromV2, updatePhotoAccuracyState } from '@/lib/nutrition/photo-log-accuracy'
import { createPhotoV2State, applyReviewedPhotoProduct } from '@/lib/nutrition/search-v2/photo-pipeline'
import { NULL_MACROS, type SearchV2Candidate } from '@/lib/nutrition/search-v2/types'
import { evaluateAutoApply } from '@/lib/nutrition/unknown-food-resolution/auto-apply'
import { verifiedProductForQuery } from '@/lib/nutrition/verified-product-lookup'
import { userMemoryForPersist } from '@/lib/checkin-utils'

test('no whole-chain serving is assigned to a generic photo or resurrected by an old selected template', () => {
  const labels = ['炒青菜（葉菜類）', '青菜', '清炒時蔬', '葉菜類', '沙拉', '炒飯', '炸物拼盤', '肉類', '海鮮', '小菜', '湯品', ...photoVegetables.map(n=>'炒'+n)]
  const old: SearchV2Candidate = {id:'old-restaurant', name:'炒青菜', store:'欣葉', source_tier:'onr', match_score:92,
    nutrition_status:'official', nutrition_source:'舊餐廳菜單', nutrition_confidence:'A', macros:{...NULL_MACROS,calories:525,protein:35,carbs:63,fat:13},explanation:''}
  for (const label of labels) {
    const original = createPhotoV2State(label)
    for (const row of [old, {...old, source_tier:'food_dna' as const},
      { ...old, source_tier:'food_dna' as const, nutrition_status:'estimated' as const, reference_serving:{servings:1,macros:old.macros} }, {...old, estimate_provenance:'generic_menu_estimate' as const, nutrition_status:'estimated' as const}]) {
      const stale = {...original, selected_candidate_id: row.id, user_confirmed:true, answers:{portion_size:'one'},
        outcome:{level:'A' as const,action:'create_official' as const,query:label,candidates:[row],official_record:row,explanation:''}}
      for (const snapshot of [original, stale, JSON.parse(JSON.stringify(buildPhotoMatchSnapshot(stale)))]) {
        const state=updatePhotoAccuracyState(photoAccuracyStateFromV2(snapshot),{portion_size:'two',user_confirmed:true})
        const saved=buildPhotoLogCommitFromAccuracy(state,{id:'test'}).payload
        assert.equal(saved?.calories,null,label)
        assert.equal(saved?.capture_status,'photo_only',label)
        assert.ok(state.v2.outcome.photo_review_reason,label)
      }
    }
  }
  for(const label of ['熟青江菜 100g','青花菜（熟）100g','炒飯配雞肉與豆腐','雞肉與菠菜湯','青江菜＋橄欖油']) assert.equal(photoVegetableContext(label),undefined,label)
  const product=verifiedProductForQuery('麥香魚','麥當勞')
  assert.ok(product)
  const exact=photoAccuracyStateFromV2(applyReviewedPhotoProduct(createPhotoV2State('炒青菜'),product))
  assert.equal(buildPhotoLogCommitFromAccuracy(exact,{id:'named'}).payload?.calories,product.calories)
})

test('weighed leaves and oil use the stated preparation; an entire plate or unknown cooking fat has no numeric total', () => {
  const base={...initialVegetablePortion('炒青菜'),vegetable:'青江菜',basis:'raw' as const,grams:'179.51',oil:'weighed' as const,oilId:'oi001',oilGrams:'4.49'}
  const known=vegetablePortionPreview(base)
  assert.ok('candidate' in known)
  assert.equal(known.candidate.macros.calories,63)
  assert.equal(known.candidate.macros.protein,2.2)
  for(const vegetable of photoVegetables) for(const basis of ['raw','cooked'] as const){
    const answer=vegetablePortionPreview({...base,vegetable,basis,grams:'100',oil:'none'})
    assert.ok('candidate' in answer,vegetable+' '+basis)
    assert.ok(answer.candidate.explanation.includes(basis==='raw'?'（生）':'（熟）'),vegetable)
  }
  for(const change of [{oil:'unknown' as const},{basis:'plate' as const},{oilId:''},{oilGrams:''},{grams:'-1'}]) assert.ok('hint' in vegetablePortionPreview({...base,...change}))
})

test('save the actual vegetable and pending oil, reopen, enter the oil and update only that same photo', async t => {
  const label='炒青菜（葉菜類）'
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost'})
  const restores:Array<()=>void>=[]
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,CustomEvent:dom.window.CustomEvent,IS_REACT_ACT_ENVIRONMENT:true})){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    restores.push(()=>{if(old)Object.defineProperty(globalThis,key,old);else Reflect.deleteProperty(globalThis,key)})
  }
  const {createRoot}=await import('react-dom/client')
  const {default:PhotoLogSheet}=await import('./PhotoLogSheet')
  const {default:PendingPhotoEditor}=await import('./PendingPhotoEditor')
  const root=createRoot(dom.window.document.getElementById('root')!)
  t.after(async()=>{await act(async()=>root.unmount());dom.window.close();restores.forEach(fn=>fn())})
  const state=photoAccuracyStateFromV2(createPhotoV2State(label))
  let draft=initialVegetablePortion(label)
  let saved:ReturnType<typeof buildDeferredPhotoLog>|undefined
  const noop=()=>{}
  const thumbnail='data:image/jpeg;base64,AA=='
  const date='2026-12-02T04:00:00Z'
  await act(async()=>root.render(<PhotoLogSheet open targetDate="2026-12-02" accuracyEnabled draft={{file:new File([],'meal.jpg'),source:'library',previewUrl:'',
    name:label,calories:null,protein_g:null,loading:false,accuracy:state}} onClose={noop} onPickFile={noop} onSave={noop} onAccuracyChange={noop} onFoodCorrection={noop}
    onDraftChange={patch=>{if(patch.vegetablePortion)draft=patch.vegetablePortion}}
    onSavePhotoOnly={()=>{saved=buildDeferredPhotoLog(label,state.v2,false,{id:'meal-old',slot:'meal2',logged_at:date},thumbnail,undefined,draft)}}/>))
  const choose=async(name:string,text:string)=>{
    const field=[...dom.window.document.querySelectorAll('label')].find(el=>el.firstChild?.textContent?.startsWith(name))?.querySelector('select,input')
    assert.ok(field,name)
    await act(async()=>{
      const proto=field.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(field,text)
      field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}))
    })
  }
  const button=(name:string)=>{const b=[...dom.window.document.querySelectorAll('button')].find(el=>el.textContent?.trim()===name);assert.ok(b,name);return b}
  assert.doesNotMatch(dom.window.document.body.textContent!,/525kcal|0.5 份|2 份/)
  await choose('實際菜種','青江菜');await choose('秤重方式','raw');await choose('這份蔬菜的淨重','179.51');await choose('這份蔬菜的用油','unknown')
  assert.match(dom.window.document.body.textContent!,/用油量待補/)
  await act(async()=>button('只存照片（營養待補）').click())
  assert.ok(saved);assert.equal(saved.calories,null);assert.equal(saved.photo_vegetable_portion?.oil,'unknown')
  assert.equal(evaluateAutoApply(saved).eligible,false)
  const original=JSON.parse(JSON.stringify(userMemoryForPersist({food_logs_today:[saved]}))).food_logs_today[0]
  await act(async()=>root.render(<PendingPhotoEditor log={original} onClose={noop}
    onSave={(query,candidate)=>{saved=completePendingPhoto(original,query,candidate)}}/>))
  await choose('這份蔬菜的用油','weighed');await choose('油品','oi001');await choose('吃下的油量','4.49')
  assert.match(dom.window.document.body.textContent!,/63 大卡/)
  await act(async()=>button('更新這筆紀錄').click())
  assert.equal(saved.calories,63);assert.equal(saved.id,'meal-old');assert.equal(saved.slot,'meal2');assert.equal(saved.logged_at,date)
  assert.equal(saved.photo_thumbnail_data_url,thumbnail);assert.equal(saved.photo_vegetable_portion,undefined)
  const reopen = resolvePortionContextFromLog(saved)
  assert.ok(reopen.kind === 'home_cooked')
  assert.deepEqual(reopen.draft.ingredients.map(row => row.amount), [179.51, 4.49])
  assert.equal(calculateHomeCookedMeal(reopen.draft)?.calories, 63)

  const valid = vegetablePortionPreview({ ...draft, oil: 'weighed', oilId: 'oi001', oilGrams: '4.49' })
  assert.ok('candidate' in valid)
  let writes = 0
  const render = async () => act(async () => root.render(<PhotoLogSheet open targetDate="2026-12-02" accuracyEnabled
    draft={{file:new File([],'meal.jpg'),source:'library',previewUrl:'',name:label,calories:null,protein_g:null,loading:false,
      accuracy:state,reviewedIngredients:valid}}
    onClose={noop} onPickFile={noop} onDraftChange={noop} onSave={() => {
      writes++
      const entry = buildFoodLogFromManualPhotoCorrection({ mode:'verified', label:valid.query, category:'unknown',
        candidate:valid.candidate, photoAi:original.photo_ai_meta! }, {id:'meal-direct', logged_at:date})
      const fromDisk = resolvePortionContextFromLog(JSON.parse(JSON.stringify(entry)))
      assert.ok(fromDisk.kind === 'home_cooked')
      assert.equal(entry.calories,63)
      assert.deepEqual(fromDisk.draft.ingredients.map(row => row.amount), [179.51,4.49])
      assert.equal(calculateHomeCookedMeal(fromDisk.draft)?.calories,63)
    }} />))
  await render()
  assert.match(dom.window.document.body.textContent!, /確認食材與份量.*63 kcal/)
  assert.equal(writes,0)
  await act(async()=>button('加入今日紀錄').click())
  assert.equal(writes,1)
})

test('the match API returns the pending ingredient decision without invoking the nutrition model again', async t => {
  const estimate = t.mock.fn(async () => { throw new Error('a restaurant portion must not be replaced by an AI portion') })
  t.mock.module('@/lib/api/auth', { namedExports: { requireApiUser: async () => ({ok:true,user:{id:'qa'}}) } })
  t.mock.module('@/lib/nutrition/ai-nutrition-fallback', { namedExports: { runAiNutritionFallback: estimate, aiEstimateToCandidate: () => null } })
  const { NextRequest } = await import('next/server')
  const { POST } = await import('@/app/api/food-photo/match/route')
  for (const label of ['炒青菜（葉菜類）','炒菠菜','沙拉','熱狗堡']) {
    const request = new NextRequest('http://localhost/api/food-photo/match', {method:'POST',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify({label})})
    const response = await POST(request)
    assert.equal(response.status,200,label)
    const body = await response.json()
    assert.equal(body.photo_v2.outcome.action,'create_unknown',label)
    assert.ok(body.photo_v2.outcome.photo_review_reason,label)
  }
  assert.equal(estimate.mock.callCount(),0)
})
