// @vitest-environment jsdom

import { fireEvent, screen, waitFor } from '@testing-library/dom'
import { Effect } from 'effect'
import { mount, type Mounted } from 'effectweb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  DashboardData,
  FieldMapping,
  StudyCard,
} from '../src/lib/domain'

const mocks = vi.hoisted(() => ({
  health: vi.fn(),
  decks: vi.fn(),
  profile: vi.fn(),
  dashboard: vi.fn(),
  reviews: vi.fn(),
  lessons: vi.fn(),
  cards: vi.fn(),
  answer: vi.fn(),
  importPackage: vi.fn(),
  backups: vi.fn(),
  restoreBackup: vi.fn(),
  settings: vi.fn(),
  updateSettings: vi.fn(),
}))

vi.mock('../src/lib/api', async (original) => ({
  ...await original<typeof import('../src/lib/api')>(),
  api: {
    ...Object.fromEntries(Object.entries(mocks).map(([key, mock]) => [
      key, (...args: unknown[]) => Effect.tryPromise({ try: () => mock(...args), catch: cause => cause }),
    ])),
    mediaUrl: (filename: string) => `/api/media?filename=${filename}`,
  },
}))

import App from '../src/App'
import { deckStorageId, profileKey, sessionStorageKey } from '../src/lib/storage'

let mounted: Mounted | undefined
function renderApp() {
  const root = document.body.appendChild(document.createElement('div'))
  mounted = mount(root, App, {})
}

const mapping: FieldMapping = {
  modelName: 'Goethe Vocab List',
  sourceWord: 'de_word',
  targetMeaning: 'en_word',
  sourceExample: 'de_sentence',
  targetExample: 'en_sentence',
  note: 'en_note',
  audio: 'de_audio',
  forwardOrd: 0,
  reverseOrd: 1,
  sourceLabel: 'German',
  targetLabel: 'English',
}

const dashboard: DashboardData = {
  deckName: 'German',
  lessonsAvailable: 2,
  reviewsDue: 7,
  learning: 1,
  completedToday: 3,
  completedYesterday: 4,
  currentStreak: 2,
  bestStreak: 5,
  dueToday: 6,
  forecast: Array.from({ length: 7 }, (_, index) => ({
    date: `2026-07-${`${28 + index}`.padStart(2, '0')}`,
    label: index ? `Day ${index}` : 'Today',
    count: index,
    cardIds: [],
  })),
  activeSpread: Array.from({ length: 8 }, (_, index) => ({
    key: `${index}`,
    label: `${index}`,
    total: index,
    segments: { reverse: index },
  })),
  spreadLegend: [{ key: 'reverse', label: 'English → German weaker' }],
  totalCards: 100,
  updatedAt: new Date().toISOString(),
}

const reviewCard: StudyCard = {
  cardId: 10,
  noteId: 5,
  modelName: 'Goethe Vocab List',
  direction: 'reverse',
  directionLabel: 'English → German',
  prompt: 'announcement',
  promptLanguage: 'english',
  canonicalAnswer: 'die Ansage',
  answerLanguage: 'german',
  acceptedAnswers: ['die Ansage'],
  sourceWord: 'die Ansage, -n',
  targetMeaning: 'announcement',
  sourceExample: 'Hören Sie auf die Ansagen.',
  targetExample: 'Listen to the announcements.',
  note: '',
  audioFilename: 'ansage.mp3',
  interval: 4,
  type: 2,
  queue: 2,
  due: 1,
  reps: 2,
  lapses: 0,
}

function supportedProfile(deckName = 'German') {
  return {
    deckName,
    modelNames: ['Goethe Vocab List'],
    fieldsByModel: {
      'Goethe Vocab List': [
        'de_word',
        'de_sentence',
        'en_word',
        'en_sentence',
        'en_note',
        'de_audio',
      ],
    },
    templatesByModel: {
      'Goethe Vocab List': {
        'Card 1': { Front: '', Back: '' },
        'Card 2': { Front: '', Back: '' },
      },
    },
    suggestedMapping: mapping,
  }
}

beforeEach(() => {
  vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(
    () => undefined,
  )
  localStorage.clear()
  window.history.replaceState({}, '', '/')
  mocks.health.mockReset().mockResolvedValue({
    connected: true,
    version: 6,
    endpoint: 'http://127.0.0.1:8765',
    profileName: 'Test',
  })
  mocks.decks.mockReset().mockResolvedValue([
    { id: 1, name: 'Default', supported: false, modelNames: [] },
    { id: 2, name: 'German', supported: true, modelNames: ['Goethe Vocab List'] },
  ])
  mocks.profile.mockReset().mockImplementation(async (deck: string) =>
    deck === 'Default'
      ? {
          deckName: 'Default',
          modelNames: [],
          fieldsByModel: {},
          templatesByModel: {},
          suggestedMapping: null,
        }
      : supportedProfile(deck),
  )
  mocks.dashboard.mockReset().mockResolvedValue(dashboard)
  mocks.reviews.mockReset().mockResolvedValue({ deckName: 'German', cards: [] })
  mocks.lessons.mockReset().mockResolvedValue({
    deckName: 'German',
    items: [],
    quizCards: [],
  })
  mocks.cards.mockReset().mockResolvedValue([])
  mocks.answer.mockReset().mockResolvedValue({ saved: true, cardId: 1, ease: 3 })
  mocks.importPackage.mockReset()
  mocks.backups.mockReset().mockResolvedValue([])
  mocks.restoreBackup.mockReset()
  mocks.settings.mockReset().mockResolvedValue({newPerDay:20,reviewsPerDay:200,desiredRetention:.9,maximumInterval:36500,learningSteps:['1m','10m'],relearningSteps:['10m'],leechThreshold:8,burySiblings:true})
  mocks.updateSettings.mockReset().mockImplementation(async (_deck,value)=>value)
})

afterEach(() => {
  mounted?.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('application integration', () => {
  it('loads and saves scheduling settings through query mutations', async () => {
    renderApp()
    fireEvent.click(await screen.findByRole('button',{name:'Deck settings'}))
    const daily=await screen.findByRole('spinbutton',{name:'New cards per day'})
    fireEvent.input(daily,{target:{value:'12'}})
    fireEvent.click(screen.getByRole('button',{name:'Save'}))
    await waitFor(()=>expect(mocks.updateSettings).toHaveBeenCalledWith('German',expect.objectContaining({newPerDay:12})))
    expect(window.location.pathname).toBe('/')
  })

  it('imports a package and displays the validation report', async () => {
    mocks.importPackage.mockResolvedValue({file:'deck.apkg',kind:'apkg',decks:1,notes:2,cards:4,studyCards:3,reviews:7,media:3,compatibility:[],backup:'/tmp/backup.sqlite'})
    vi.spyOn(window,'confirm').mockReturnValue(true)
    renderApp()
    fireEvent.click(await screen.findByRole('button',{name:'Deck settings'}))
    const file=new File(['fixture'],'deck.apkg',{type:'application/octet-stream'})
    fireEvent.change(await screen.findByLabelText('Anki package'),{target:{files:[file]}})
    fireEvent.click(screen.getByRole('button',{name:'Import package'}))
    expect(await screen.findByText('Import validated')).toBeTruthy()
    expect(screen.getByText(/2 notes, 4 cards, 7 reviews/)).toBeTruthy()
    expect(screen.getByText(/3 of 4 cards have a study prompt and answer/)).toBeTruthy()
  })

  it('shows backup restore failures without leaving settings', async () => {
    mocks.backups.mockResolvedValue(['ankikani-before-import-test.sqlite'])
    mocks.restoreBackup.mockRejectedValue(new Error('Backup is damaged'))
    vi.spyOn(window,'confirm').mockReturnValue(true)
    renderApp()
    fireEvent.click(await screen.findByRole('button',{name:'Deck settings'}))
    fireEvent.click(await screen.findByRole('button',{name:'Restore'}))
    expect((await screen.findByRole('alert')).textContent).toContain('Backup is damaged')
    expect(window.location.pathname).toBe('/settings')
  })

  it('restores and updates active deck selection through localStorage', async () => {
    localStorage.setItem('ankikani.activeDeck', 'German')
    renderApp()

    const selector = await screen.findByRole('combobox', { name: 'Active deck' })
    expect(selector.textContent).toBe('German')
    await screen.findByRole('heading', { name: 'Lessons' })
    expect(screen.queryByText('Recall, then reveal')).toBeNull()
    expect(screen.queryByText('Deck dashboard')).toBeNull()
    expect(screen.queryByText('Next 24 hours')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Today\b/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()
    fireEvent.click(selector)
    fireEvent.click(await screen.findByRole('option', {name:'Default'}))

    await screen.findByText('Nothing to study here yet')
    expect(localStorage.getItem(profileKey('Test'))).toBe('Default')
  })

  it('switches storage and deck state when Anki profile changes', async () => {
    let activeProfile = 'First profile'
    mocks.health.mockImplementation(async () => ({
      connected: true,
      version: 6,
      endpoint: 'http://127.0.0.1:8765',
      profileName: activeProfile,
    }))
    localStorage.setItem(profileKey('First profile'), 'German')
    localStorage.setItem(profileKey('Second profile'), 'Default')

    renderApp()
    const selector = await screen.findByRole('combobox', { name: 'Active deck' })
    expect(selector.textContent).toBe('German')
    await waitFor(() => expect(mocks.profile).toHaveBeenCalledWith('German'))
    await screen.findByRole('heading', { name: 'Lessons' })
    mocks.health.mockClear()

    activeProfile = 'Second profile'
    mocks.health.mockResolvedValue({
      connected: true,
      version: 6,
      endpoint: 'http://127.0.0.1:8765',
      profileName: activeProfile,
    })
    window.dispatchEvent(new window.Event('focus'))

    await waitFor(() => {
      expect(mocks.health).toHaveBeenCalledTimes(1)
      expect(mocks.profile).toHaveBeenCalledWith('Default')
      expect(selector.textContent).toBe('Default')
    })
    await screen.findByText('Nothing to study here yet')
    expect(mocks.profile).toHaveBeenCalledWith('Default')
  })

  it('leaves an active session when the Anki profile changes', async () => {
    let activeProfile = 'First profile'
    mocks.health.mockImplementation(async () => ({
      connected: true,
      version: 6,
      endpoint: 'http://127.0.0.1:8765',
      profileName: activeProfile,
    }))
    localStorage.setItem(profileKey('First profile'), 'German')
    localStorage.setItem(profileKey('Second profile'), 'German')
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [reviewCard],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    await screen.findByRole('heading', { name: reviewCard.prompt })
    expect(window.location.pathname).toBe('/reviews')

    activeProfile = 'Second profile'
    window.dispatchEvent(new window.Event('focus'))

    await screen.findByRole('heading', { name: 'Lessons' })
    expect(window.location.pathname).toBe('/')
  })

  it('loads oversized forecast days in endpoint-sized chunks', async () => {
    const cardIds = Array.from({ length: 501 }, (_, index) => index + 1)
    mocks.dashboard.mockResolvedValue({
      ...dashboard,
      forecast: dashboard.forecast.map((day, index) =>
        index === 1 ? { ...day, count: cardIds.length, cardIds } : day,
      ),
    })

    renderApp()
    fireEvent.click(
      await screen.findByRole('button', { name: /Day 1.*501/ }),
    )

    await waitFor(() => expect(mocks.cards).toHaveBeenCalledTimes(2))
    expect(mocks.cards.mock.calls[0]?.[1]).toHaveLength(500)
    expect(mocks.cards.mock.calls[1]?.[1]).toHaveLength(1)
    expect(screen.getByRole('dialog', { name: /Day 1.*501 scheduled/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('shows field mapping for an unsupported note schema', async () => {
    localStorage.setItem('ankikani.activeDeck', 'German')
    mocks.profile.mockResolvedValue({
      deckName: 'German',
      modelNames: ['Basic'],
      fieldsByModel: { Basic: ['Front', 'Back'] },
      templatesByModel: {
        Basic: {
          Forward: { Front: '', Back: '' },
          Reverse: { Front: '', Back: '' },
        },
      },
      suggestedMapping: null,
    })

    renderApp()
    await screen.findByRole('heading', { name: 'Deck setup' })
    expect(screen.getByText('Prompt')).toBeTruthy()
    expect(screen.getByText('Answer')).toBeTruthy()
  })

  it('recovers from a disconnected Anki state through Retry', async () => {
    mocks.health
      .mockRejectedValueOnce(new Error('AnkiConnect is unavailable'))
      .mockResolvedValueOnce({
        connected: true,
        version: 6,
        endpoint: 'http://127.0.0.1:8765',
        profileName: 'Test',
      })

    renderApp()
    expect(await screen.findByRole('heading', { name: 'Import your Anki collection' })).toBeTruthy()
    expect(screen.getByLabelText(/package/i, { selector: 'input' })).toBeTruthy()
    const retry = await screen.findByRole('button', { name: 'Retry connection' })
    fireEvent.click(retry)

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Active deck' })).toBeTruthy()
    })
  })

  it('resumes correction details without losing the typed answer', async () => {
    localStorage.setItem('ankikani.activeDeck', 'German')
    const storage = sessionStorageKey(
      deckStorageId('Test', supportedProfile()),
      'review',
    )
    localStorage.setItem(
      storage,
      JSON.stringify({
        index: 0,
        phase: 'correction',
        input: 'der Ansage',
        result: null,
        cards: [{ ...reviewCard, audioFilename: 'stale-profile-audio.mp3' }],
      }),
    )
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [reviewCard],
    })
    mocks.cards.mockResolvedValue([reviewCard])
    window.history.replaceState({}, '', '/reviews')

    renderApp()
    await screen.findByRole('button', { name: 'Continue' })
    expect(mocks.dashboard).not.toHaveBeenCalled()
    expect(window.location.pathname).toBe('/reviews')
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe(
      'der Ansage',
    )
    expect((screen.getByRole('textbox') as HTMLInputElement).readOnly).toBe(true)
    const expectedAnswer = screen.getByLabelText('die Ansage')
    expect(expectedAnswer.querySelector('.text-red-600')?.textContent).toBe('die')
    expect(screen.getByText(reviewCard.sourceExample)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Replay audio' })).toBeTruthy()
    expect(mocks.cards).toHaveBeenCalledWith('German', [reviewCard.cardId], expect.anything())
    await waitFor(() => {
      expect(localStorage.getItem(storage)).toContain('"audioFilename":"ansage.mp3"')
      expect(localStorage.getItem(storage)).not.toContain('stale-profile-audio.mp3')
    })
  })

  it('restores queues larger than the card endpoint limit in chunks', async () => {
    const cards = Array.from({ length: 501 }, (_, index) => ({
      ...reviewCard,
      cardId: index + 1,
      noteId: index + 1000,
    }))
    const storage = sessionStorageKey(
      deckStorageId('Test', supportedProfile()),
      'review',
    )
    localStorage.setItem(
      storage,
      JSON.stringify({
        index: 0,
        phase: 'answering',
        input: '',
        result: null,
        cards,
      }),
    )
    mocks.reviews.mockResolvedValue({ deckName: 'German', cards })
    mocks.cards.mockImplementation(
      async (_deck: string, cardIds: number[]) =>
        cardIds.map((cardId) => cards[cardId - 1]),
    )
    window.history.replaceState({}, '', '/reviews')

    renderApp()
    await screen.findByRole('button', { name: 'Check answer' })
    expect(mocks.cards).toHaveBeenCalledTimes(2)
    expect(mocks.cards.mock.calls[0]?.[1]).toHaveLength(500)
    expect(mocks.cards.mock.calls[1]?.[1]).toHaveLength(1)
  })

  it('preserves practice-only cards while restoring a session', async () => {
    const storage = sessionStorageKey(
      deckStorageId('Test', supportedProfile()),
      'review',
    )
    localStorage.setItem(
      storage,
      JSON.stringify({
        index: 0,
        phase: 'answering',
        input: '',
        result: null,
        cards: [{ ...reviewCard, practiceOnly: true }],
      }),
    )
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [],
    })
    mocks.cards.mockResolvedValue([reviewCard])
    mocks.dashboard.mockResolvedValue({ ...dashboard, reviewsDue: 0 })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Resume reviews' }))
    const input = await screen.findByRole('textbox')
    fireEvent.input(input, {
      target: { value: reviewCard.canonicalAnswer },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    await screen.findByRole('button', { name: 'Continue' })

    expect(mocks.answer).not.toHaveBeenCalled()
  })

  it('does not color article-like text on non-German cards', async () => {
    const englishCard: StudyCard = {
      ...reviewCard,
      direction: 'forward',
      prompt: 'movie title',
      promptLanguage: 'english',
      canonicalAnswer: 'die hard',
      answerLanguage: 'english',
      acceptedAnswers: ['die hard'],
    }
    localStorage.setItem('ankikani.activeDeck', 'German')
    const storage = sessionStorageKey(
      deckStorageId('Test', supportedProfile()),
      'review',
    )
    localStorage.setItem(
      storage,
      JSON.stringify({
        index: 0,
        phase: 'correction',
        input: 'wrong',
        result: null,
        cards: [englishCard],
      }),
    )
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [englishCard],
    })
    mocks.cards.mockResolvedValue([englishCard])
    window.history.replaceState({}, '', '/reviews')

    renderApp()
    await screen.findByRole('button', { name: 'Continue' })
    const expectedAnswer = screen.getByText('die hard')
    expect(expectedAnswer.querySelector('.text-red-600')).toBeNull()
  })

  it.each([true, false])('grades a grammar choice directly (correct: %s)', async correct => {
    const answer = "You mustn't forget it."
    const wrong = "You mustn't be late."
    const card = { ...reviewCard, prompt: 'You must remember your password. …',
      canonicalAnswer: answer, acceptedAnswers: [answer], answerLanguage: 'english',
      exerciseInstruction: 'Find the sentence with a similar meaning.', exerciseChoices: [[answer, wrong]] }
    mocks.reviews.mockResolvedValue({ deckName: 'German', cards: [card] })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    const choice = await screen.findByRole('button', { name: correct ? answer : wrong })
    expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.click(choice)
    const next = await screen.findByRole('button', { name: 'Continue' })
    if (!correct) fireEvent.click(next)
    await waitFor(() => expect(mocks.answer).toHaveBeenCalledWith(card.cardId, correct ? 3 : 1, expect.any(String)))
  })

  it('keeps the last missed review in the session until correct and records Again once', async () => {
    mocks.reviews.mockResolvedValue({ deckName: 'German', cards: [reviewCard] })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    for (const value of ['wrong', 'still wrong', reviewCard.canonicalAnswer]) {
      const input = await screen.findByRole('textbox')
      fireEvent.input(input, { target: { value } })
      fireEvent.click(await screen.findByRole('button', { name: 'Check answer' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
      if (value !== reviewCard.canonicalAnswer) await screen.findByRole('button', { name: 'Check answer' })
    }
    await screen.findByRole('heading', { name: '1 review done' })
    expect(mocks.answer).toHaveBeenCalledOnce()
    expect(mocks.answer).toHaveBeenCalledWith(reviewCard.cardId, 1, expect.any(String))
  })

  it('focuses the dashboard return button after the last review', async () => {
    mocks.reviews.mockResolvedValue({ deckName: 'German', cards: [reviewCard] })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    fireEvent.input(await screen.findByRole('textbox'), { target: { value: reviewCard.canonicalAnswer } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    const action = await screen.findByRole('button', { name: 'Return to dashboard' })
    await waitFor(() => expect(document.activeElement).toBe(action))
    expect(action.hasAttribute('data-auto-focused')).toBe(true)
    action.blur()
    action.focus()
    expect(action.hasAttribute('data-auto-focused')).toBe(false)
    fireEvent.click(action)
    await screen.findByRole('button', { name: 'Start reviews' })
  })

  it('starts the next completed review session with the fresh server queue', async () => {
    mocks.reviews.mockResolvedValueOnce({ deckName: 'German', cards: [reviewCard] })
    mocks.reviews.mockResolvedValue({ deckName: 'German', cards: [{ ...reviewCard, cardId: 42, prompt: 'Newly due' }] })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    fireEvent.input(await screen.findByRole('textbox'), { target: { value: reviewCard.canonicalAnswer } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Return to dashboard' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    await screen.findByRole('heading', { name: 'Newly due' })
  })

  it.each(['', '   '])('keeps an unanswered first review open on submit (%j)', async value => {
    mocks.reviews.mockResolvedValue({ deckName: 'German', cards: [reviewCard] })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    const input = await screen.findByRole('textbox') as HTMLInputElement
    fireEvent.input(input, { target: { value } })
    fireEvent.submit(input.form!)
    fireEvent.submit(input.form!)
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    expect(mocks.answer).not.toHaveBeenCalled()
    expect(input.readOnly).toBe(false)
    fireEvent.input(input, { target: { value: reviewCard.canonicalAnswer } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    await screen.findByRole('button', { name: 'Continue' })
    expect(mocks.answer).toHaveBeenCalledWith(reviewCard.cardId, 3, expect.any(String))
  })

  it('continues with Again without a separate correction check', async () => {
    const nextCard: StudyCard = {
      ...reviewCard,
      cardId: reviewCard.cardId + 1,
      noteId: reviewCard.noteId + 1,
      prompt: 'connection',
      canonicalAnswer: 'die Verbindung',
      acceptedAnswers: ['die Verbindung'],
    }
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [reviewCard, nextCard],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    const input = await screen.findByRole('textbox')
    fireEvent.input(input, { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    await screen.findByRole('button', { name: 'Continue' })
    expect(mocks.answer).not.toHaveBeenCalled()
    expect(screen.getByText(reviewCard.sourceExample)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Replay audio' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(mocks.answer).toHaveBeenCalledWith(
      reviewCard.cardId, 1, expect.any(String),
    ))
    await screen.findByRole('heading', { name: nextCard.prompt })
  })

  it('grades a corrected retype as Good from the details screen', async () => {
    const nextCard: StudyCard = {
      ...reviewCard,
      cardId: reviewCard.cardId + 1,
      noteId: reviewCard.noteId + 1,
      prompt: 'connection',
    }
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [reviewCard, nextCard],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    const input = await screen.findByRole('textbox')
    fireEvent.input(input, { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    await screen.findByRole('button', { name: 'Continue' })
    expect(input.readOnly).toBe(true)
    fireEvent.keyDown(input, { key: 'j', ctrlKey: true })
    expect(window.HTMLMediaElement.prototype.play).toHaveBeenCalled()

    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(input.readOnly).toBe(false)
    expect(input.value).toBe('')
    expect(screen.queryByText(reviewCard.sourceExample)).toBeNull()
    expect(
      screen.getByRole('textbox').closest('.card-shell')?.getAttribute('style'),
    ).toContain('white')
    fireEvent.input(input, { target: { value: reviewCard.canonicalAnswer } })
    expect(mocks.answer).not.toHaveBeenCalled()
    expect(
      screen.getByRole('textbox').closest('.card-shell')?.getAttribute('style'),
    ).toContain('white')
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    await waitFor(() => expect(mocks.answer).toHaveBeenCalledWith(
      reviewCard.cardId, 3, expect.any(String),
    ))
    expect(screen.getByRole('heading', { name: reviewCard.prompt })).toBeTruthy()
    await waitFor(() => {
      expect(
        screen.getByRole('textbox').closest('.card-shell')?.getAttribute('style'),
      ).toContain('var(--mint-soft)')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('heading', { name: nextCard.prompt })
  })

  it('does not advance when a retyped correction is still wrong', async () => {
    const nextCard: StudyCard = {
      ...reviewCard,
      cardId: reviewCard.cardId + 1,
      noteId: reviewCard.noteId + 1,
      prompt: 'connection',
    }
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [reviewCard, nextCard],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    const input = await screen.findByRole('textbox')
    fireEvent.input(input, { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    await screen.findByRole('button', { name: 'Continue' })

    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(screen.queryByText(reviewCard.sourceExample)).toBeNull()
    expect(
      screen.getByRole('textbox').closest('.card-shell')?.getAttribute('style'),
    ).toContain('white')
    fireEvent.input(input, { target: { value: 'still wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    expect(mocks.answer).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: reviewCard.prompt })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: nextCard.prompt })).toBeNull()
    expect(screen.getByText(reviewCard.sourceExample)).toBeTruthy()
    expect(input.readOnly).toBe(true)
    expect(
      screen.getByRole('textbox').closest('.card-shell')?.getAttribute('style'),
    ).toContain('var(--coral-soft)')
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy()
    expect(window.HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2)
  })

  it('refreshes the visible dashboard every minute and when returning to the tab', async () => {
    const intervals = vi.spyOn(window, 'setInterval')
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    try {
      renderApp()
      await screen.findByRole('button', { name: 'Start reviews' })
      const tick = intervals.mock.calls.find(([, delay]) => delay === 60_000)?.[0]
      if (typeof tick !== 'function') throw new Error('Missing dashboard timer')
      mocks.dashboard.mockClear()
      tick()
      await waitFor(() => expect(mocks.dashboard).toHaveBeenCalledTimes(1))
      visibility.mockReturnValue('hidden')
      fireEvent(document, new Event('visibilitychange'))
      tick()
      expect(mocks.dashboard).toHaveBeenCalledTimes(1)
      visibility.mockReturnValue('visible')
      fireEvent(document, new Event('visibilitychange'))
      await waitFor(() => expect(mocks.dashboard).toHaveBeenCalledTimes(2))
      fireEvent.click(screen.getByRole('button', { name: 'Start reviews' }))
      tick()
      expect(mocks.dashboard).toHaveBeenCalledTimes(2)
    } finally {
      intervals.mockRestore()
      visibility.mockRestore()
    }
  })

  it('autoplays each vocabulary recording when entering and advancing a lesson', async () => {
    const tracks = ['ansage.mp3', 'anschluss.mp3']
    mocks.lessons.mockResolvedValue({
      deckName: 'German', quizCards: [reviewCard],
      items: tracks.map((audioFilename, index) => ({
        ...reviewCard, noteId: index + 1, audioFilename, contentKind: 'text', cards: [reviewCard],
      })),
    })
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start lessons' }))
    const play = vi.mocked(window.HTMLMediaElement.prototype.play)
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Next card' }))
    await waitFor(() => expect(play).toHaveBeenCalledTimes(2))
    expect(play.mock.instances.map(audio => new URL((audio as HTMLAudioElement).src).searchParams.get('filename'))).toEqual(tracks)
  })

  it('autoplays answer audio on a mistake and allows replay from correction details', async () => {
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [{
        ...reviewCard,
        promptAudioFilename: 'prompt.mp3',
        promptAudioFilenames: ['prompt.mp3'],
      }],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    const input = await screen.findByRole('textbox')
    fireEvent.input(input, { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    await screen.findByRole('button', { name: 'Continue' })

    const play = vi.mocked(window.HTMLMediaElement.prototype.play)
    expect(play).toHaveBeenCalledOnce()
    expect((play.mock.instances[0] as HTMLAudioElement).src).toContain('filename=ansage.mp3')
    fireEvent.keyDown(input, { key: 'j', ctrlKey: true })
    expect(play).toHaveBeenCalledTimes(2)
    expect((play.mock.instances[1] as HTMLAudioElement).src).toContain('filename=ansage.mp3')
    fireEvent.click(screen.getByRole('button', { name: 'Open dashboard' }))
    expect(window.HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(2)
  })

  it('replays prompt audio from correction details when answer audio is absent', async () => {
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [{
        ...reviewCard,
        audioFilename: undefined,
        audioFilenames: [],
        promptAudioFilename: 'prompt.mp3',
        promptAudioFilenames: ['prompt.mp3'],
      }],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    const input = await screen.findByRole('textbox')
    fireEvent.input(input, { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    await screen.findByRole('button', { name: 'Continue' })

    const play = vi.mocked(window.HTMLMediaElement.prototype.play)
    expect(play).toHaveBeenCalledOnce()
    expect((play.mock.instances[0] as HTMLAudioElement).src).toContain('filename=prompt.mp3')
    play.mockClear()
    fireEvent.keyDown(input, { key: 'j', ctrlKey: true })
    expect(play).toHaveBeenCalledOnce()
  })

  it('uses Ctrl+J for audio while the answer input is editable', async () => {
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [{
        ...reviewCard,
        promptAudioFilename: 'prompt.mp3',
        promptAudioFilenames: ['prompt.mp3'],
      }],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    const input = await screen.findByRole('textbox')
    const shortcuts = screen.getByLabelText('Keyboard shortcuts')
    expect(shortcuts.textContent).toContain('Ctrl+J')

    const play = vi.mocked(window.HTMLMediaElement.prototype.play)
    play.mockClear()
    fireEvent.keyDown(input, { key: 'j' })
    expect(play).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'j', ctrlKey: true })
    expect(play).toHaveBeenCalledOnce()
  })

  it('renders array-only prompt audio and exposes its shortcut', async () => {
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [{
        ...reviewCard,
        audioFilename: null,
        audioFilenames: [],
        promptAudioFilename: null,
        promptAudioFilenames: ['prompt.mp3'],
      }],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    expect(await screen.findByRole('button', { name: 'Play prompt' })).toBeTruthy()
    expect(screen.getByLabelText('Keyboard shortcuts').textContent).toContain(
      'Ctrl+J Replay audio',
    )
  })

  it('does not advertise audio shortcuts on cards without audio', async () => {
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [{
        ...reviewCard,
        audioFilename: null,
        audioFilenames: [],
        promptAudioFilename: null,
        promptAudioFilenames: [],
      }],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    await screen.findByRole('textbox')
    expect(screen.getByLabelText('Keyboard shortcuts').textContent).not.toContain(
      'Replay audio',
    )
  })

  it('skips a card when Anki reports that its grade is stale', async () => {
    const nextCard = {
      ...reviewCard,
      cardId: reviewCard.cardId + 1,
      noteId: reviewCard.noteId + 1,
      prompt: 'connection',
    }
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [reviewCard, nextCard],
    })
    mocks.answer.mockResolvedValue({
      saved: false,
      stale: true,
      cardId: reviewCard.cardId,
      ease: 3,
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    const input = await screen.findByRole('textbox')
    fireEvent.input(input, { target: { value: reviewCard.canonicalAnswer } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))

    await screen.findByRole('heading', { name: nextCard.prompt })
    expect(screen.queryByText(reviewCard.sourceExample)).toBeNull()
  })

  it('ignores malformed saved review state', async () => {
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [reviewCard],
    })
    const storage = sessionStorageKey(
      deckStorageId('Test', supportedProfile()),
      'review',
    )
    localStorage.setItem(
      storage,
      JSON.stringify({
        index: -3,
        phase: 'broken',
        inputs: 42,
        cards: 'not cards',
      }),
    )

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    expect(await screen.findByRole('heading', { name: reviewCard.prompt }))
      .toBeTruthy()
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('')
  })

  it('does not leave dashboard for a saved session', async () => {
    localStorage.setItem('ankikani.activeDeck', 'German')
    localStorage.setItem(
      'ankikani.session.German.review',
      JSON.stringify({
        index: 0,
        phase: 'correction',
        input: 'der Ansage',
        result: null,
        cards: [reviewCard],
      }),
    )

    renderApp()
    await screen.findByRole('heading', { name: 'Lessons' })
    expect(window.location.pathname).toBe('/')
    expect(screen.queryByText('Expected answer')).toBeNull()
  })

  it('uses dedicated routes for reviews and lessons', async () => {
    localStorage.setItem('ankikani.activeDeck', 'German')
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [reviewCard],
    })
    mocks.lessons.mockResolvedValue({
      deckName: 'German',
      items: [{
        noteId: reviewCard.noteId,
        sourceWord: reviewCard.sourceWord,
        targetMeaning: reviewCard.targetMeaning,
        sourceExample: reviewCard.sourceExample,
        targetExample: reviewCard.targetExample,
        note: reviewCard.note,
        audioFilename: reviewCard.audioFilename,
        cards: [reviewCard],
      }],
      quizCards: [reviewCard],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    await screen.findByText(reviewCard.prompt)
    expect(window.location.pathname).toBe('/reviews')
    expect(screen.queryByText('Recall this')).toBeNull()
    expect(screen.getAllByText('1 / 1')).toHaveLength(1)
    expect(screen.getByRole('progressbar', { name: 'Session progress' }).getAttribute('aria-valuenow')).toBe('1')
    fireEvent.input(screen.getByRole('textbox'), {
      target: { value: reviewCard.canonicalAnswer },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    await screen.findByRole('button', { name: 'Continue' })
    expect(screen.queryByText('Correct')).toBeNull()
    expect(screen.getByRole('textbox').closest('.card-shell')?.getAttribute('style')).toContain('var(--mint-soft)')

    fireEvent.click(screen.getByRole('button', { name: 'Open dashboard' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start lessons' }))
    const lessonAnswer = await screen.findByLabelText(
      reviewCard.canonicalAnswer,
    )
    expect(lessonAnswer.querySelector('.text-red-600')?.textContent).toBe('die')
    expect(window.location.pathname).toBe('/lessons')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(window.location.pathname).toBe('/lessons')
  })

  it('returns to the selected deck dashboard when switching decks in a session', async () => {
    mocks.reviews.mockResolvedValue({
      deckName: 'German',
      cards: [reviewCard],
    })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    await screen.findByRole('heading', { name: reviewCard.prompt })
    expect(window.location.pathname).toBe('/reviews')

    fireEvent.click(screen.getByRole('combobox', { name: 'Active deck' }))
    fireEvent.click(await screen.findByRole('option', {name:'Default'}))

    await screen.findByText('Nothing to study here yet')
    expect(window.location.pathname).toBe('/')
  })

  it('retries a failed session load without leaving the route', async () => {
    mocks.reviews
      .mockRejectedValueOnce(new Error('AnkiConnect connection was interrupted.'))
      .mockResolvedValueOnce({ deckName: 'German', cards: [reviewCard] })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    expect(await screen.findByText('Could not start session')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('AnkiConnect connection was interrupted.')
    expect(window.location.pathname).toBe('/reviews')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText(reviewCard.prompt)
    expect(window.location.pathname).toBe('/reviews')
  })

  it.each([['Again', 1], ['Good', 3]])('grades a revealed illustration as %s', async (label, ease) => {
    mocks.reviews.mockResolvedValue({ deckName:'German', cards:[{
      ...reviewCard, selfGrade:true, canonicalAnswer:'', acceptedAnswers:[], answerImageFilenames:['key.png'],
    }] })
    renderApp()
    fireEvent.click(await screen.findByRole('button', {name:'Start reviews'}))
    fireEvent.click(await screen.findByRole('button', {name:'Show answer'}))
    expect(mocks.answer).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', {name:String(label)}))
    await waitFor(() => expect(mocks.answer).toHaveBeenCalledWith(reviewCard.cardId, ease, expect.any(String)))
  })

  it('preserves answer and queue position when grading fails', async () => {
    mocks.reviews.mockResolvedValue({ deckName: 'German', cards: [reviewCard] })
    mocks.answer
      .mockRejectedValueOnce(new Error('AnkiConnect connection was interrupted.'))
      .mockResolvedValueOnce({ saved: true, cardId: reviewCard.cardId, ease: 3 })

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Start reviews' }))
    const input = await screen.findByRole('textbox')
    fireEvent.input(input, { target: { value: reviewCard.canonicalAnswer } })
    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Answer and queue position are preserved',
    )
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe(
      reviewCard.canonicalAnswer,
    )
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1')

    fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
    await screen.findByRole('button', { name: 'Continue' })
    expect(screen.getByLabelText('Keyboard shortcuts').textContent).toContain('Ctrl+J')
    const play = vi.mocked(window.HTMLMediaElement.prototype.play)
    play.mockClear()
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'r' })
    expect(play).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'j', ctrlKey: true })
    expect(play).toHaveBeenCalledOnce()
  })
})
