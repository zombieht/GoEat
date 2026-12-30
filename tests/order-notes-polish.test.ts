import assert from 'node:assert/strict'
import test from 'node:test'
import { buildMessage } from '../lib/notify/format'
import { notifyOrderLabel, orderLabel, toggleNoteTag } from '../lib/order-groups'

test('菜单按语言使用括号，通知按语言使用冒号，无备注时只显示姓名', () => {
  const dad = { userId: '1', userName: '爸爸', note: '少辣' }
  const alice = { userId: '2', userName: 'Alice', note: 'Less spicy' }
  assert.equal(orderLabel(dad), '爸爸（少辣）')
  assert.equal(orderLabel(alice, false), 'Alice (Less spicy)')
  assert.equal(notifyOrderLabel(dad), '爸爸：少辣')
  assert.equal(notifyOrderLabel(alice, false), 'Alice: Less spicy')
  for (const zh of [true, false]) {
    const person = { userId: '3', userName: 'Bob' }
    assert.equal(orderLabel(person, zh), 'Bob')
    assert.equal(notifyOrderLabel(person, zh), 'Bob')
  }
})

test('快捷标签可反复添加和移除，保留手写备注', () => {
  assert.equal(toggleNoteTag(' ', '少辣', '、'), '少辣')
  let note = '  菜切小块  '
  for (let i = 0; i < 2; i++) {
    const added = toggleNoteTag(note, '少辣', '、')
    assert.equal(added, '菜切小块、少辣')
    const removed = toggleNoteTag(added, '少辣', '、')
    assert.equal(removed, '菜切小块')
    note = removed
  }
})

test('移除首、中、尾和重复标签时清理空白和多余分隔符', () => {
  for (const note of [
    '少辣、少油、免香菜',
    '少油、少辣、免香菜',
    '少油、免香菜、少辣',
    ' 、 少辣、 少油、、少辣 、免香菜、 ',
  ]) {
    assert.equal(toggleNoteTag(note, '少辣', '、'), '少油、免香菜')
  }
  assert.equal(toggleNoteTag('少辣', '少辣', '、'), '')
  assert.equal(toggleNoteTag('1,000 g, Less oil', 'Less oil', ', '), '1,000 g')
  assert.equal(toggleNoteTag('A, Less oil, B', 'Less oil', ', '), 'A, B')
})

test('追加时计入分隔符长度，恰好五十字可以保存和移除', () => {
  const base = '菜'.repeat(47)
  const full = base + '、少辣'
  assert.equal(toggleNoteTag(base, '少辣', '、'), full)
  assert.equal(toggleNoteTag(full, '少辣', '、'), base)
  assert.equal(toggleNoteTag(base + '菜', '少辣', '、'), null)
  assert.equal(toggleNoteTag('a'.repeat(41), 'Less oil', ', '), null)
})

test('开做通知中英文菜单都只用一层括号', () => {
  for (const locale of ['zh', 'en'] as const) {
    const zh = locale === 'zh'
    const people = [
      { userId: '1', userName: zh ? '爸爸' : 'Alice', note: zh ? '少辣' : 'Less spicy' },
      { userId: '2', userName: zh ? '妈妈' : 'Bob', note: zh ? '少油' : undefined },
    ]
    const message = buildMessage('cooking', {
      locale,
      familyName: '我家',
      meal: {
        id: 'm1',
        title: null,
        mealType: 'dinner',
        date: '2026-12-30',
        diningTime: '18:30',
        deadline: '16:30',
      },
      dishes: [{
        name: zh ? '辣椒炒肉' : 'Mapo Tofu',
        total: 1,
        people: people.map((p) => p.userName),
        labels: people.map((p) => notifyOrderLabel(p, zh)),
      }],
      cookName: null,
      link: null,
    })
    assert.equal(
      message.text.split('\n')[1],
      zh ? '· 辣椒炒肉（爸爸：少辣、妈妈：少油）' : '· Mapo Tofu (Alice: Less spicy, Bob)',
    )
  }
})
