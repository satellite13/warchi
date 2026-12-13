export const diagramTypesMessages = {
  ru: {
    diagramTypes: {
      groupTitle: 'Типы диаграмм',
      entityTitle: 'Тип диаграммы',
      add: 'Добавить тип диаграммы',
      uniqueBy: 'Уникальность',
      uniqueByHint:
        'В одной модели не может быть двух диаграмм этого типа с одинаковыми значениями выбранных свойств. Выбирать можно только обязательные свойства.',
      uniqueByEmpty: 'Нет обязательных свойств: отметьте свойство обязательным, чтобы выбрать его.',
      uniqueByNone: 'Без ограничения',
      typeLabel: 'Тип диаграммы',
      noType: 'Без типа',
      typeProperties: 'Свойства типа диаграммы',
      diagramProperties: 'Свойства диаграммы',
      attrsPending: 'Загружаем свойства диаграммы…',
      typeNotInCatalog: 'Тип не найден в каталоге',
      validationTypeMissing:
        'Тип диаграммы «{diagram}» не найден в каталоге. Выберите другой тип или снимите его.',
      validationRequired:
        'У диаграммы «{diagram}» не заполнено обязательное свойство типа «{type}»: «{prop}».',
      validationOutOfSchema:
        'У диаграммы «{diagram}» есть свойства вне схемы типа: {keys}. Удалите их в блоке «Свойства вне схемы».',
      uniqueConflict:
        'В модели уже есть диаграмма типа «{type}» с {values}: «{diagram}». Измените значения или тип.',
      outOfSchemaTitle: 'Свойства вне схемы',
      outOfSchemaHint:
        'Записаны в attrs мимо схемы типа (MCP, скрипты). Только чтение; удалённый ключ уйдёт при сохранении.',
      outOfSchemaAttrsBadge: 'attrs',
      outOfSchemaRemove: 'Удалить ключ «{key}»',
      outOfSchemaKey: 'Ключ',
      outOfSchemaValue: 'Значение',
      notations: 'Нотации',
      allowedNodeTypes: 'Типы нод',
      allowedLinkTypes: 'Типы связей',
      restrictionAny: 'Без ограничения',
      restrictionHint:
        'Пустой список снимает ограничение. Типы нод и связей ограничивают, что можно положить на диаграмму этого типа; заметки и контейнеры не ограничиваются.',
      nodeTypeNotAllowed:
        'Тип ноды «{nodeType}» нельзя добавить на диаграмму типа «{type}». Разрешены: {allowed}.',
      linkTypeNotAllowed:
        'Тип связи «{linkType}» нельзя добавить на диаграмму типа «{type}». Разрешены: {allowed}.',
      validationNotationNotAllowed:
        'Тип «{type}» не разрешён для нотации диаграммы «{diagram}». Выберите другой тип или снимите его.',
      validationElementsNotAllowed:
        'На диаграмме «{diagram}» есть элементы, недопустимые для типа «{type}»: {elements}. Удалите их с диаграммы или снимите тип.',
      warningElementsNotAllowed:
        'На диаграмме «{diagram}» остались элементы, недопустимые для типа «{type}»: {elements}. Сохранение разрешено, но новые такие элементы добавить нельзя.',
      serverElementNotAllowed:
        'Сервер отклонил элементы, недопустимые для типа диаграммы: {elements}.',
      serverNotationNotAllowed: 'Тип диаграммы не разрешён для её нотации.',
    },
  },
  en: {
    diagramTypes: {
      groupTitle: 'Diagram types',
      entityTitle: 'Diagram type',
      add: 'Add diagram type',
      uniqueBy: 'Uniqueness',
      uniqueByHint:
        'A model cannot contain two diagrams of this type with equal values of the selected properties. Only required properties can be selected.',
      uniqueByEmpty: 'No required properties: mark a property as required to select it.',
      uniqueByNone: 'No constraint',
      typeLabel: 'Diagram type',
      noType: 'No type',
      typeProperties: 'Diagram type properties',
      diagramProperties: 'Diagram properties',
      attrsPending: 'Loading diagram properties…',
      typeNotInCatalog: 'Type not found in the catalog',
      validationTypeMissing:
        'The type of diagram "{diagram}" is not in the catalog. Pick another type or clear it.',
      validationRequired:
        'Diagram "{diagram}" is missing required property "{prop}" of type "{type}".',
      validationOutOfSchema:
        'Diagram "{diagram}" has properties outside its type schema: {keys}. Remove them in "Out-of-schema properties".',
      uniqueConflict:
        'The model already has a diagram of type "{type}" with {values}: "{diagram}". Change the values or the type.',
      outOfSchemaTitle: 'Out-of-schema properties',
      outOfSchemaHint:
        'Written to attrs bypassing the type schema (MCP, scripts). Read-only; a removed key is dropped on save.',
      outOfSchemaAttrsBadge: 'attrs',
      outOfSchemaRemove: 'Remove key "{key}"',
      outOfSchemaKey: 'Key',
      outOfSchemaValue: 'Value',
      notations: 'Notations',
      allowedNodeTypes: 'Node types',
      allowedLinkTypes: 'Link types',
      restrictionAny: 'No restriction',
      restrictionHint:
        'An empty list removes the restriction. Node and link types limit what can be placed on a diagram of this type; notes and containers are not restricted.',
      nodeTypeNotAllowed:
        'Node type "{nodeType}" cannot be added to a diagram of type "{type}". Allowed: {allowed}.',
      linkTypeNotAllowed:
        'Link type "{linkType}" cannot be added to a diagram of type "{type}". Allowed: {allowed}.',
      validationNotationNotAllowed:
        'Type "{type}" is not allowed for the notation of diagram "{diagram}". Pick another type or clear it.',
      validationElementsNotAllowed:
        'Diagram "{diagram}" contains elements not allowed for type "{type}": {elements}. Remove them from the diagram or clear the type.',
      warningElementsNotAllowed:
        'Diagram "{diagram}" still contains elements not allowed for type "{type}": {elements}. Saving is allowed, but new such elements cannot be added.',
      serverElementNotAllowed:
        'The server rejected elements not allowed for the diagram type: {elements}.',
      serverNotationNotAllowed: 'The diagram type is not allowed for its notation.',
    },
  },
}
