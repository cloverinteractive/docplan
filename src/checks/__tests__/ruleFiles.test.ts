import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { findRuleProblems } from '../ruleFiles.js'

const RULE_SET = { core: 'api/AGENTS.md', folder: 'api/agents', maxLines: 3 }

describe('findRuleProblems', () => {
  it('finds nothing when every rule file is linked, in any form of link', () => {
    assert.deepEqual(
      findRuleProblems({
        ruleSet: RULE_SET,
        coreText:
          '[Tests](agents/tests.md)\n[Forms](./agents/forms.md#errors)\n[Docs](../docs/a.md)\n',
        ruleFiles: ['api/agents/forms.md', 'api/agents/tests.md'],
      }),
      [],
    )
  })

  it('reports a long core file, a rule file with no link and a link to nothing', () => {
    const problems = findRuleProblems({
      ruleSet: RULE_SET,
      coreText: '# Rules\n\n[Gone](agents/gone.md)\n[Gone](agents/gone.md)\n',
      ruleFiles: ['api/agents/forms.md'],
    })

    assert.equal(problems.length, 3)
    assert.match(problems[0] ?? '', /4 lines \(limit 3\)/)
    assert.match(problems[1] ?? '', /api\/agents\/forms\.md has no link/)
    assert.match(problems[2] ?? '', /links to api\/agents\/gone\.md, which doesn't exist/)
  })

  it('accepts a project without rules, but not rules without a core file', () => {
    const missingCore = { ruleSet: RULE_SET, coreText: undefined }

    assert.deepEqual(findRuleProblems({ ...missingCore, ruleFiles: [] }), [])

    assert.equal(findRuleProblems({ ...missingCore, ruleFiles: ['api/agents/forms.md'] }).length, 1)
  })
})
