import { describe, it, expect } from 'vitest'
import { buildAudiences, pickFromRows, describeAudience, parseAudiences, EMPTY_PICK } from '@/lib/audience'

const T1 = '11111111-1111-4111-8111-111111111111', T2 = '22222222-2222-4222-8222-222222222222', M1 = '33333333-3333-4333-8333-333333333333', M2 = '44444444-4444-4444-8444-444444444444'

describe('buildAudiences', () => {
  it('nothing chosen means nobody', () => expect(buildAudiences(EMPTY_PICK)).toEqual([]))
  it('"everyone" is the whole organisation and nothing else', () => expect(buildAudiences({ ...EMPTY_PICK, everyone: true, teams: [T1], people: [M1] })).toEqual([{ kind: 'organisation' }]))
  it('two teams are two rows, each once', () => expect(buildAudiences({ ...EMPTY_PICK, teams: [T1, T2, T1] })).toEqual([{ kind: 'team', team_id: T1 }, { kind: 'team', team_id: T2 }]))
  it('voice parts narrow the chosen teams instead of widening them', () => {
    expect(buildAudiences({ ...EMPTY_PICK, teams: [T1, T2], voiceParts: ['soprano'] })).toEqual([{ kind: 'voice_part', voice_part: 'soprano', team_id: T1 }, { kind: 'voice_part', voice_part: 'soprano', team_id: T2 }])
  })
  it('parts with no team are organisation-wide parts', () => expect(buildAudiences({ ...EMPTY_PICK, voiceParts: ['tenor'], instruments: ['Drums'] })).toEqual([{ kind: 'voice_part', voice_part: 'tenor' }, { kind: 'instrument', instrument: 'Drums' }]))
  it('unknown voice parts are dropped, blanks trimmed', () => expect(buildAudiences({ ...EMPTY_PICK, voiceParts: ['yodel', ' alto '], instruments: ['  ', ' Piano '] })).toEqual([{ kind: 'voice_part', voice_part: 'alto' }, { kind: 'instrument', instrument: 'Piano' }]))
  it('named people are added on top of a team', () => expect(buildAudiences({ ...EMPTY_PICK, teams: [T1], people: [M1, M2, M1] })).toEqual([{ kind: 'team', team_id: T1 }, { kind: 'member', membership_id: M1 }, { kind: 'member', membership_id: M2 }]))
})

describe('round trip and wording', () => {
  it('pickFromRows reverses buildAudiences', () => {
    const p = { everyone: false, teams: [T1], voiceParts: ['alto'], instruments: [], people: [M1] }
    expect(pickFromRows(buildAudiences(p))).toEqual(p)
  })
  it('describes an audience in plain words', () => {
    const rows = buildAudiences({ ...EMPTY_PICK, teams: [T1], voiceParts: ['soprano'], people: [M1] })
    expect(describeAudience(rows, () => 'Choir', () => 'Erin')).toBe('Choir sopranos, Erin')
    expect(describeAudience([], () => '', () => '')).toBe('Nobody is invited yet')
    expect(describeAudience([{ kind: 'organisation' }], () => '', () => '')).toBe('Everyone in the organisation')
  })
  it('rejects anything that is not a short list', () => {
    expect(parseAudiences('{"kind":"organisation"}')).toBeNull()
    expect(parseAudiences('not json')).toBeNull()
    expect(parseAudiences(JSON.stringify(Array.from({ length: 51 }, () => ({ kind: 'organisation' }))))).toBeNull()
    expect(parseAudiences('[{"kind":"organisation"}]')).toEqual([{ kind: 'organisation' }])
  })
})
