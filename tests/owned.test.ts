import { Database } from 'bun:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const neuralRuntime = vi.hoisted(() => ({ rwkvAvailable: vi.fn(() => false), refreshReviewScores: vi.fn() }))
vi.mock('../server/rwkv/refresh', () => neuralRuntime)

const testDirectory = mkdtempSync(path.join(tmpdir(), 'ankikani-owned-'))
process.env.ANKIKANI_DATA_DIR = testDirectory

let owned: typeof import('../server/owned')

beforeAll(async () => {
  owned = await import('../server/owned')
  const database = new Database(owned.collectionPath())
  owned.createSchema(database)
  database.query('INSERT INTO meta VALUES(?,?)').run('profile','Test')
  database.query('INSERT INTO decks VALUES(?,?)').run(1,'Deck')
  database.query('INSERT INTO models VALUES(?,?,?)').run('Basic','["Front","Back"]','{"Card 1":{"Front":"{{Front}}","Back":"{{Back}}"}}')
  database.query('INSERT INTO notes VALUES(?,?,?,?)').run(10,'Basic','{"Front":{"value":"one","order":0},"Back":{"value":"eins","order":1}}','[]')
  const insert = database.query(`INSERT INTO cards(id,note_id,deck_name,ord,question,answer,interval,type,queue,due,due_at,reps,lapses,remaining,modified,flags,stability,difficulty,scheduled_days,learning_steps,last_review)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  insert.run(100,10,'Deck',0,'one','eins',3,2,2,0,Date.now()-3_600_000,2,0,0,0,0,3,5.5,3,0,Date.now()-3*86400000)
  insert.run(101,10,'Deck',1,'eins','one',3,2,2,0,Date.now()-3_600_000,2,0,0,0,0,3,5.5,3,0,Date.now()-3*86400000)
  database.query('INSERT INTO settings VALUES(?,?)').run('Deck',JSON.stringify({...owned.DEFAULT_SETTINGS,burySiblings:true}))
  database.close()
})

afterAll(() => {
  owned.closeCollection()
  rmSync(testDirectory,{recursive:true,force:true})
})

describe('owned collection scheduler', () => {
  it('releases learning and review cards together at the hour shown on the dashboard', () => {
    const database = new Database(owned.collectionPath())
    const config = owned.getOwnedDeckProfile('Deck').suggestedConfig!
    const hour = Date.UTC(2026, 4, 4, 12)
    vi.useFakeTimers({toFake:['Date']})
    try {
      database.query('UPDATE cards SET queue=1, due_at=? WHERE id=100').run(hour+60_000)
      database.query('UPDATE cards SET due_at=? WHERE id=101').run(hour+600_000)
      vi.setSystemTime(hour+3_599_999)
      expect(owned.getOwnedDashboard('Deck',config)).toMatchObject({reviewsDue:0,nextReviewAt:new Date(hour+3_600_000).toISOString()})
      vi.setSystemTime(hour+3_600_000)
      expect(owned.getOwnedDashboard('Deck',config).reviewsDue).toBeGreaterThan(0)
      database.query('UPDATE cards SET queue=-1 WHERE id=100').run()
      expect(owned.getOwnedDashboard('Deck',config).reviewsDue).toBe(1)
    } finally {
      vi.useRealTimers()
      database.query('UPDATE cards SET queue=2, due_at=?').run(Date.now()-3_600_000)
      database.close()
    }
  })

  it('treats wildcard characters in parent deck names literally', () => {
    const database = new Database(owned.collectionPath())
    database.query('UPDATE cards SET deck_name=? WHERE id=100').run('A_B::child')
    database.query('UPDATE cards SET deck_name=? WHERE id=101').run('AxB::other')
    try {
      const config = owned.getOwnedDeckProfile('A_B').suggestedConfig!
      expect(owned.getOwnedCards([100,101], 'A_B', config).map(card => card.cardId)).toEqual([100])
    } finally {
      database.query("UPDATE cards SET deck_name='Deck'").run()
      database.close()
    }
  })

  it('counts available lesson items within the card budget, excluding buried cards', () => {
    const database = new Database(owned.collectionPath())
    database.query('UPDATE cards SET queue=0').run()
    const config = owned.getOwnedDeckProfile('Deck').suggestedConfig!
    try {
      owned.updateOwnedSettings('Deck', {...owned.DEFAULT_SETTINGS, newPerDay:1})
      expect(owned.getOwnedDashboard('Deck',config).lessonsAvailable).toBe(0)
      database.query('UPDATE cards SET buried_until=? WHERE id=101').run(Date.now()+86400000)
      expect(owned.getOwnedDashboard('Deck',config).lessonsAvailable).toBe(1)
      database.query('UPDATE cards SET buried_until=? WHERE id=100').run(Date.now()+86400000)
      expect(owned.getOwnedDashboard('Deck',config).lessonsAvailable).toBe(0)
    } finally {
      database.query('UPDATE cards SET queue=2, buried_until=NULL').run()
      owned.updateOwnedSettings('Deck',owned.DEFAULT_SETTINGS)
      database.close()
    }
  })

  it('includes a buried review in the forecast on the day it becomes available', () => {
    const database = new Database(owned.collectionPath())
    const tomorrow = new Date()
    tomorrow.setHours(24,0,0,0)
    database.query('UPDATE cards SET buried_until=? WHERE id=101').run(tomorrow.getTime())
    try {
      const config = owned.getOwnedDeckProfile('Deck').suggestedConfig!
      const dashboard = owned.getOwnedDashboard('Deck',config)
      expect(dashboard.forecast[1].cardIds).toContain(101)
      expect(dashboard.forecast[0].cardIds).not.toContain(101)
    } finally {
      database.query('UPDATE cards SET buried_until=NULL WHERE id=101').run()
      database.close()
    }
  })

  it('counts a word once and includes both due directions in its session', () => {
    const config = owned.getOwnedDeckProfile('Deck').suggestedConfig!
    expect(owned.getOwnedDashboard('Deck',config).reviewsDue).toBe(1)
    expect(owned.getOwnedReviewSession('Deck',config).cards).toHaveLength(2)
  })

  it('keeps the same order when only the minutes within a review batch change', () => {
    const database = new Database(owned.collectionPath())
    const config = owned.getOwnedDeckProfile('Deck').suggestedConfig!
    const hour = Math.floor(Date.now()/3_600_000)*3_600_000
    const setDue = database.query('UPDATE cards SET due_at=? WHERE id=?')
    const order = () => owned.getOwnedReviewSession('Deck',config).cards.map(card => card.cardId)
    try {
      owned.updateOwnedSettings('Deck',{...owned.DEFAULT_SETTINGS,burySiblings:false})
      setDue.run(hour-60_000,100)
      setDue.run(hour-120_000,101)
      const original = order()
      expect([...original].sort()).toEqual([100,101])
      setDue.run(hour-120_000,100)
      setDue.run(hour-60_000,101)
      expect(order()).toEqual(original)
    } finally {
      owned.updateOwnedSettings('Deck',owned.DEFAULT_SETTINGS)
      database.close()
    }
  })

  it('ranks both due directions and ignores obsolete scores', () => {
    const database = new Database(owned.collectionPath())
    const config = owned.getOwnedDeckProfile('Deck').suggestedConfig!
    const previous = Date.now() - 86400000
    database.query('UPDATE cards SET due_at=? WHERE id=100').run(previous)
    const today = new Date().toLocaleDateString('sv-SE')
    database.query('INSERT INTO revlog(id,card_id,ease) VALUES(?,?,3)').run(previous,101)
    database.query('INSERT INTO instant_scores VALUES(?,?,?,?)').run(101,previous,today,0.3)
    try {
      neuralRuntime.rwkvAvailable.mockReturnValue(true)
      owned.updateOwnedSettings('Deck',{...owned.DEFAULT_SETTINGS,neuralReviewOrder:false})
      expect(owned.getOwnedReviewSession('Deck',config).cards[0].cardId).toBe(100)
      owned.updateOwnedSettings('Deck',{...owned.DEFAULT_SETTINGS,neuralReviewOrder:true})
      neuralRuntime.rwkvAvailable.mockReturnValue(false)
      expect(owned.getOwnedReviewSession('Deck',config).cards[0].cardId).toBe(100)
      neuralRuntime.rwkvAvailable.mockReturnValue(true)
      expect(owned.getOwnedReviewSession('Deck',config).cards.map(card => card.cardId)).toEqual([101,100])
      database.query('INSERT INTO revlog(id,card_id,ease) VALUES(?,?,3)').run(previous+1,101)
      expect(owned.getOwnedReviewSession('Deck',config).cards.map(card => card.cardId)).toEqual([100,101])
    } finally {
      neuralRuntime.rwkvAvailable.mockReturnValue(false)
      database.query('DELETE FROM instant_scores WHERE card_id=101').run()
      database.query('DELETE FROM revlog WHERE card_id=101').run()
      database.close()
    }
  })

  it('grades once, persists FSRS state, and keeps the due sibling available for the next session', () => {
    expect(owned.answerOwnedCard(100,3,'request-1')).toEqual({saved:true,cardId:100,ease:3})
    expect(owned.answerOwnedCard(100,3,'request-1')).toEqual({saved:true,cardId:100,ease:3})
    const database = new Database(owned.collectionPath())
    const answered = database.query('SELECT queue,due_at,reps FROM cards WHERE id=100').get() as {queue:number;due_at:number;reps:number}
    const sibling = database.query('SELECT buried_until FROM cards WHERE id=101').get() as {buried_until:number}
    const logs = database.query('SELECT kind FROM revlog').all()
    database.close()
    expect(answered.queue).toBe(2)
    expect(answered.due_at).toBeGreaterThan(Date.now())
    expect(answered.reps).toBe(3)
    expect(sibling.buried_until).toBeNull()
    expect(owned.getOwnedReviewSession('Deck',owned.getOwnedDeckProfile('Deck').suggestedConfig!).cards.map(card => card.cardId)).toEqual([101])
    expect(logs).toEqual([{kind:1}])
  })

  it('enforces the review limit across sessions and avoids revlog ID collisions', () => {
    owned.updateOwnedSettings('Deck',{...owned.DEFAULT_SETTINGS,reviewsPerDay:1})
    const database = new Database(owned.collectionPath())
    database.query('UPDATE cards SET buried_until=NULL,due_at=?,queue=2,type=2 WHERE id=101').run(Date.now()-3_600_000)
    database.query('UPDATE revlog SET id=?').run(Date.now()+10_000)
    database.close()
    const config = owned.getOwnedDeckProfile('Deck').suggestedConfig!
    expect(owned.getOwnedReviewSession('Deck',config).cards).toHaveLength(0)
    expect(owned.answerOwnedCard(101,3,'request-2')).toMatchObject({saved:true})
    const reopened = new Database(owned.collectionPath())
    const ids = reopened.query('SELECT id FROM revlog ORDER BY id').all() as Array<{id:number}>
    reopened.close()
    expect(ids[1].id).toBeGreaterThan(ids[0].id)
  })

  it('rejects invalid scheduling settings', () => {
    expect(() => owned.updateOwnedSettings('Deck',{...owned.DEFAULT_SETTINGS,desiredRetention:1})).toThrow('Desired retention')
    expect(() => owned.updateOwnedSettings('Deck',{...owned.DEFAULT_SETTINGS,learningSteps:[]})).toThrow('Steps')
    expect(() => owned.updateOwnedSettings('Deck',{...owned.DEFAULT_SETTINGS,maximumInterval:0})).toThrow('Maximum interval')
  })
})
