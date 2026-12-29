// 动态配置表单的字段编译与点路径草稿读写（单一事实源，零 any）。

export type ConfigArrayItemKind = 'none' | 'string' | 'object' | 'other'

export type ConfigOption = {
  value: string
  label: string
}

export type ConfigField = {
  path: string[]
  key: string
  label: string
  description: string
  type: 'string' | 'number' | 'boolean' | 'object' | 'array'
  enumOptions: ConfigOption[]
  required: boolean
  currentValue: unknown
  defaultValue: unknown
  schema: Record<string, unknown>
  itemKind: ConfigArrayItemKind
  itemTitle: string
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function plainObject(value: unknown): Record<string, unknown> {
  return isPlainRecord(value) ? value : {}
}

export function stringField(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function cloneConfigValue<T>(value: T): T {
  if (value === undefined) return value
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

export function cloneConfigObject(value: unknown): Record<string, unknown> {
  return isPlainRecord(value) ? cloneConfigValue(value) : {}
}

export function normalizeConfigPath(path: readonly string[] | string): string[] {
  const parts = Array.isArray(path) ? path : String(path ?? '').split('.')
  return parts.map((part) => String(part ?? '').trim()).filter(Boolean)
}

function isIndexSegment(segment: string): boolean {
  return /^\d+$/.test(segment)
}

function writeNestedValue(
  container: Record<string, unknown> | unknown[],
  segments: readonly string[],
  index: number,
  value: unknown,
): void {
  const segment = segments[index]
  if (index === segments.length - 1) {
    if (Array.isArray(container) && isIndexSegment(segment)) {
      container[Number(segment)] = value
    } else if (!Array.isArray(container)) {
      container[segment] = value
    }
    return
  }

  const nextSegment = segments[index + 1]
  const current = Array.isArray(container) && isIndexSegment(segment)
    ? container[Number(segment)]
    : !Array.isArray(container)
      ? container[segment]
      : undefined

  let child: Record<string, unknown> | unknown[]
  if (Array.isArray(current) || isPlainRecord(current)) {
    child = current
  } else {
    child = isIndexSegment(nextSegment) ? [] : {}
    if (Array.isArray(container) && isIndexSegment(segment)) {
      container[Number(segment)] = child
    } else if (!Array.isArray(container)) {
      container[segment] = child
    }
  }
  writeNestedValue(child, segments, index + 1, value)
}

export function setConfigValueAtPath(
  source: Record<string, unknown>,
  path: readonly string[] | string,
  value: unknown,
): Record<string, unknown> {
  const draft = cloneConfigObject(source)
  const segments = normalizeConfigPath(path)
  if (!segments.length) return draft
  writeNestedValue(draft, segments, 0, value)
  return draft
}

export function removeConfigValueAtPath(
  source: Record<string, unknown>,
  path: readonly string[] | string,
): Record<string, unknown> {
  const draft = cloneConfigObject(source)
  const segments = normalizeConfigPath(path)
  if (!segments.length) return draft

  let cursor: Record<string, unknown> | unknown[] = draft
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index]
    const next: unknown = Array.isArray(cursor) && isIndexSegment(segment)
      ? cursor[Number(segment)]
      : !Array.isArray(cursor)
        ? cursor[segment]
        : undefined
    if (!Array.isArray(next) && !isPlainRecord(next)) return draft
    cursor = next
  }

  const last = segments[segments.length - 1]
  if (Array.isArray(cursor) && isIndexSegment(last)) {
    const pos = Number(last)
    if (pos >= 0 && pos < cursor.length) cursor.splice(pos, 1)
    return draft
  }
  if (!Array.isArray(cursor)) {
    delete cursor[last]
  }
  return draft
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key)
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item ?? '').trim()).filter(Boolean) : []
}

function orderedUniqueStrings(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values) {
    const key = String(value ?? '').trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  return out
}

function inferFieldType(
  schema: Record<string, unknown>,
  currentValue: unknown,
  defaultValue: unknown,
): ConfigField['type'] {
  const rawType = stringField(schema.type)
  if (rawType === 'boolean') return 'boolean'
  if (rawType === 'number' || rawType === 'integer') return 'number'
  if (rawType === 'object') return 'object'
  if (rawType === 'array') return 'array'
  const value = currentValue !== undefined && currentValue !== null ? currentValue : defaultValue
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'number') return 'number'
  if (Array.isArray(value)) return 'array'
  if (isPlainRecord(value)) return 'object'
  return 'string'
}

function inferArrayItemKind(
  schema: Record<string, unknown>,
  currentValue: unknown,
): ConfigArrayItemKind {
  const items = plainObject(schema.items)
  const rawType = stringField(items.type)
  if (rawType === 'string') return 'string'
  if (rawType === 'object') return 'object'
  if (rawType !== '') return 'other'
  if (Array.isArray(currentValue) && currentValue.some((item) => isPlainRecord(item))) return 'object'
  return 'string'
}

function enumOptionsFromSchema(schema: Record<string, unknown>): ConfigOption[] {
  const labels = plainObject(schema.enumLabels ?? schema['x-enumLabels'])
  return stringArray(schema.enum).map((value) => ({
    value,
    label: stringField(labels[value]) || value,
  }))
}

function makeField(
  pathPrefix: readonly string[],
  key: string,
  propertySchema: Record<string, unknown>,
  currentValue: unknown,
  defaultValue: unknown,
  required: boolean,
): ConfigField {
  return {
    path: [...pathPrefix, key],
    key,
    label: stringField(propertySchema.title) || key,
    description: stringField(propertySchema.description),
    type: inferFieldType(propertySchema, currentValue, defaultValue),
    enumOptions: enumOptionsFromSchema(propertySchema),
    required,
    currentValue,
    defaultValue,
    schema: propertySchema,
    itemKind: inferArrayItemKind(propertySchema, currentValue),
    itemTitle: stringField(plainObject(propertySchema.items).title),
  }
}

function buildChildFields(
  pathPrefix: readonly string[],
  schema: Record<string, unknown>,
  defaults: Record<string, unknown>,
  values: Record<string, unknown>,
): ConfigField[] {
  const required = new Set(stringArray(schema.required))
  const properties = plainObject(schema.properties)
  const keys = orderedUniqueStrings([
    ...Object.keys(properties),
    ...Object.keys(defaults),
    ...Object.keys(values),
  ])
  return keys.map((key) => {
    const propertySchema = plainObject(properties[key])
    const defaultValue = hasOwn(defaults, key) ? defaults[key] : propertySchema.default
    return makeField(pathPrefix, key, propertySchema, values[key], defaultValue, required.has(key))
  })
}

export function buildConfigFields(
  schemaRaw: unknown,
  defaultConfigRaw: unknown,
  draftConfigRaw: unknown,
): ConfigField[] {
  return buildChildFields([], plainObject(schemaRaw), plainObject(defaultConfigRaw), plainObject(draftConfigRaw))
}

export function buildObjectChildFields(
  schemaRaw: unknown,
  valueRaw: unknown,
  pathPrefix: readonly string[],
  defaultRaw?: unknown,
): ConfigField[] {
  return buildChildFields(pathPrefix, plainObject(schemaRaw), plainObject(defaultRaw), plainObject(valueRaw))
}

export function buildArrayItemFields(
  itemSchemaRaw: unknown,
  itemValueRaw: unknown,
  pathPrefix: readonly string[],
): ConfigField[] {
  return buildObjectChildFields(itemSchemaRaw, itemValueRaw, pathPrefix)
}

export function arrayItemSeed(itemSchemaRaw: unknown): Record<string, unknown> {
  const itemSchema = plainObject(itemSchemaRaw)
  const seedRaw = hasOwn(itemSchema, 'default') ? cloneConfigValue(itemSchema.default) : {}
  const seed: Record<string, unknown> = isPlainRecord(seedRaw) ? { ...seedRaw } : {}
  const properties = plainObject(itemSchema.properties)
  for (const key of Object.keys(properties)) {
    const property = plainObject(properties[key])
    if (!hasOwn(seed, key) && hasOwn(property, 'default')) {
      seed[key] = cloneConfigValue(property.default)
    }
  }
  return seed
}

export function isBlankConfigValue(value: unknown): boolean {
  return value === undefined || value === null
}
