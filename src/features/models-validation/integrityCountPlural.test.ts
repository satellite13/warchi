import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import { messages } from '@/i18n/messages'
import { russianPlural } from '@/i18n/russianPlural'

function countLabel(
  locale: 'ru' | 'en',
  key: 'errorCount' | 'warningCount',
  count: number
): string {
  const i18n = createI18n({
    legacy: false,
    locale,
    messages,
    pluralRules: { ru: russianPlural },
  })
  return i18n.global.t(`models.validationIntegrity.${key}`, { count }, count)
}

describe('integrity count labels', () => {
  it('uses Russian plural forms', () => {
    expect(countLabel('ru', 'errorCount', 0)).toBe('0 ошибок')
    expect(countLabel('ru', 'errorCount', 1)).toBe('1 ошибка')
    expect(countLabel('ru', 'errorCount', 2)).toBe('2 ошибки')
    expect(countLabel('ru', 'errorCount', 5)).toBe('5 ошибок')
    expect(countLabel('ru', 'errorCount', 21)).toBe('21 ошибка')
    expect(countLabel('ru', 'warningCount', 1)).toBe('1 предупреждение')
    expect(countLabel('ru', 'warningCount', 3)).toBe('3 предупреждения')
    expect(countLabel('ru', 'warningCount', 11)).toBe('11 предупреждений')
  })

  it('uses English plural forms', () => {
    expect(countLabel('en', 'errorCount', 1)).toBe('1 error')
    expect(countLabel('en', 'errorCount', 2)).toBe('2 errors')
    expect(countLabel('en', 'warningCount', 1)).toBe('1 warning')
    expect(countLabel('en', 'warningCount', 4)).toBe('4 warnings')
  })

  it('pluralizes duplicate-copy badges', () => {
    const label = (locale: 'ru' | 'en', count: number) => {
      const i18n = createI18n({
        legacy: false,
        locale,
        messages,
        pluralRules: { ru: russianPlural },
      })
      return i18n.global.t('models.validationReportCopies', { count }, count)
    }
    expect(label('ru', 1)).toBe('1 копия')
    expect(label('ru', 2)).toBe('2 копии')
    expect(label('ru', 5)).toBe('5 копий')
    expect(label('en', 1)).toBe('1 copy')
    expect(label('en', 2)).toBe('2 copies')
  })
})
