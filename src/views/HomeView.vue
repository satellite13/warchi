<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { useRouter } from "vue-router"
import { useI18n } from "vue-i18n"
import AppHeader from "../components/layout/AppHeader.vue"
import MainLayout from "../layouts/MainLayout.vue"
import AppFooter from "../components/layout/AppFooter.vue"
import { useAuth } from "../composables/useAuth"
import { useFeatureGrants } from "../composables/useFeatureGrants"
import { useDashboard, type RecentCommentItem } from "../composables/useDashboard"
import { useFavorites, type FavoriteDiagramItem } from "../composables/useFavorites"
import { useActivityFormatting } from "../composables/useActivityFormatting"
import type { FeatureGrantKey } from "@/domain/featureGrants/catalog"
import { DEFAULT_ENTITY_ICONS } from "../config/iconOptions"
import CompactEntityRow from "../components/list/CompactEntityRow.vue"
import EmptyState from "../components/list/EmptyState.vue"
import { uploadNotationExportDocument } from "@/features/notations/composables/uploadNotationExport"
import { useNotationIconImport } from "@/features/notations/composables/useNotationIconImport"
import NotationImportIconResolveDialog from "@/features/notations/components/NotationImportIconResolveDialog.vue"
import changelogRu from "../../CHANGELOG.ru.md?raw"
import changelogEn from "../../CHANGELOG.md?raw"

const router = useRouter()
const { t, locale } = useI18n()

const changelogRaw = computed(() => {
  if (locale.value === "ru") return changelogRu
  return changelogEn
})
const { currentUser } = useAuth()
const { hasGrant } = useFeatureGrants()
const { isLoading, stats, recentModels, recentNotations, recentDiagrams, recentComments } = useDashboard()
const { favoriteIds, loadFavoriteDiagrams } = useFavorites()
const favoriteDiagrams = ref<FavoriteDiagramItem[]>([])
const isFavoritesLoading = ref(true)

const refreshFavoriteDiagrams = async (): Promise<void> => {
  const page = await loadFavoriteDiagrams(0, 5)
  favoriteDiagrams.value = page.items
  isFavoritesLoading.value = false
}

watch(
  favoriteIds,
  () => {
    void refreshFavoriteDiagrams()
  },
  { immediate: true }
)
const appVersion = import.meta.env.APP_VERSION ?? "dev"

const notationPackageInputRef = ref<HTMLInputElement | null>(null)
const isImportingNotation = ref(false)
const importStatusMessage = ref<string | null>(null)
const importErrorMessage = ref<string | null>(null)
const { showIconResolve, missingIcons, prepareDocument, applyRemap, cancelResolve } =
  useNotationIconImport()

const greeting = computed(() => {
  const hour = new Date().getHours()
  if (hour < 6) return t("home.greetingNight")
  if (hour < 12) return t("home.greetingMorning")
  if (hour < 18) return t("home.greetingDay")
  return t("home.greetingEvening")
})

const userDisplayName = computed(() => {
  const firstName = currentUser.value?.firstName?.trim()
  if (firstName) return firstName
  const email = currentUser.value?.email?.trim()
  if (email) return email
  return t("common.user")
})

const STAT_CARD_GRANTS: Partial<Record<string, FeatureGrantKey>> = {
  notations: "notation.nav",
  nodeTypes: "type.nav",
  linkTypes: "type.nav",
}

const QUICK_ACTION_GRANTS: Record<string, FeatureGrantKey> = {
  "create-model": "model.create",
  "import-model": "model.importPackage",
  "create-notation": "notation.create",
  "import-notation": "notation.import",
  "type-editor": "type.nav",
  shapes: "shape.nav",
  scripts: "validationScript.nav",
}

const statCards = computed(() =>
  [
    {
      key: "models",
      icon: DEFAULT_ENTITY_ICONS.model,
      label: t("home.models"),
      value: stats.value.models,
      color: "#7c5cfc",
      route: "models",
    },
    {
      key: "notations",
      icon: DEFAULT_ENTITY_ICONS.notation,
      label: t("home.notations"),
      value: stats.value.notations,
      color: "#2bb896",
      route: "notations",
    },
    {
      key: "nodeTypes",
      icon: DEFAULT_ENTITY_ICONS.nodeType,
      label: t("home.nodeTypes"),
      value: stats.value.nodeTypes,
      color: "#f59e42",
      route: "types",
    },
    {
      key: "linkTypes",
      icon: DEFAULT_ENTITY_ICONS.link,
      label: t("home.linkTypes"),
      value: stats.value.linkTypes,
      color: "#e05a9e",
      route: "types",
    },
  ].filter(card => {
    const grant = STAT_CARD_GRANTS[card.key]
    return !grant || hasGrant(grant)
  })
)

const quickActions = computed(() =>
  [
    {
      key: "create-model",
      icon: "add_circle",
      label: t("home.quickCreateModel"),
      route: "models" as const,
      color: "#7c5cfc",
    },
    {
      key: "import-model",
      icon: "upload",
      label: t("home.quickImportModel"),
      route: "models" as const,
      query: { import: "package" },
      color: "#7c5cfc",
    },
    {
      key: "create-notation",
      icon: "add_circle",
      label: t("home.quickCreateNotation"),
      route: "notations" as const,
      color: "#2bb896",
    },
    {
      key: "import-notation",
      icon: "upload",
      label: t("home.quickImportNotation"),
      action: "import-notation" as const,
      color: "#2bb896",
    },
    {
      key: "type-editor",
      icon: DEFAULT_ENTITY_ICONS.nodeType,
      label: t("home.quickTypeEditor"),
      route: "types" as const,
      color: "#f59e42",
    },
    {
      key: "shapes",
      icon: "hexagon",
      label: t("home.quickShapes"),
      route: "shapes" as const,
      color: "#3d8bfd",
    },
    {
      key: "scripts",
      icon: "terminal",
      label: t("home.quickScripts"),
      route: "validation-scripts" as const,
      color: "#8b5cf6",
    },
  ].filter(action => hasGrant(QUICK_ACTION_GRANTS[action.key]!))
)


const { formatRelativeDate } = useActivityFormatting(t, locale)

const goTo = (name: string) => router.push({ name })

function diagramMeta(item: { modelName: string; updatedAt: string | null }): string {
  const time = formatRelativeDate(item.updatedAt)
  if (item.modelName && time) return `${item.modelName} · ${time}`
  return item.modelName || time
}

function openDiagram(item: { id: string; modelId: string }): void {
  void router.push({
    name: "model-editor",
    params: { id: item.modelId },
    query: { diagramId: item.id },
  })
}

function openRecentComment(item: RecentCommentItem): void {
  const query: Record<string, string> = {
    diagramId: item.diagramId,
    tab: "comments",
    commentId: item.threadId,
  }
  if (item.instanceId && item.targetType !== "diagram") {
    query.instanceId = item.instanceId
    query.targetType = item.targetType
  }
  void router.push({ name: "model-editor", params: { id: item.modelId }, query })
}

const MENTION_TOKEN_RE = /@\[([^\]]*)]\((?:user|oidc):[^)]*\)/g

function commentExcerpt(bodyMd: string): string {
  const plain = bodyMd
    .replace(/!\[[^\]]*]\([^)]*\)/g, "")
    .replace(MENTION_TOKEN_RE, (_m, name: string) => `@${name}`)
    .replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
    .replace(/[*_`>#]/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (plain.length <= 140) return plain
  return plain.slice(0, 139).trimEnd() + "…"
}

function openNotationPackagePicker() {
  if (!hasGrant("notation.import") || isImportingNotation.value) return
  importErrorMessage.value = null
  importStatusMessage.value = null
  const input = notationPackageInputRef.value
  if (!input) return
  input.value = ""
  const withPicker = input as HTMLInputElement & { showPicker?: () => void }
  if (typeof withPicker.showPicker === "function") {
    withPicker.showPicker()
  } else {
    input.click()
  }
}

function handleQuickAction(action: (typeof quickActions.value)[number]) {
  const requiredGrant = QUICK_ACTION_GRANTS[action.key]
  if (requiredGrant && !hasGrant(requiredGrant)) return
  if ("action" in action && action.action === "import-notation") {
    openNotationPackagePicker()
    return
  }
  if ("route" in action && action.route) {
    void router.push({
      name: action.route,
      query: "query" in action ? action.query : undefined,
    })
  }
}

async function onNotationPackageSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ""
  if (!file || isImportingNotation.value || !hasGrant("notation.import")) return

  isImportingNotation.value = true
  importErrorMessage.value = null
  importStatusMessage.value = t("notations.packageImporting")
  try {
    importStatusMessage.value = t("notations.packageImportProcessing")
    let document: unknown
    try {
      document = JSON.parse(await file.text())
    } catch {
      importStatusMessage.value = null
      importErrorMessage.value = t("notations.packageImportBadRequest")
      return
    }
    const prepared = await prepareDocument(document)
    if (prepared === "resolve") {
      importStatusMessage.value = null
      return
    }
    const result = await uploadNotationExportDocument(prepared)

    if (!result.ok) {
      importStatusMessage.value = null
      if (result.code === "CONFLICT") {
        importErrorMessage.value = t("notations.packageImportConflict")
      } else if (result.status === 504 || result.status === 502) {
        importErrorMessage.value = t("notations.packageImportTimeout")
      } else if (result.code === "BAD_REQUEST") {
        importErrorMessage.value = result.message?.trim()
          ? t("notations.packageImportError", { message: result.message })
          : t("notations.packageImportBadRequest")
      } else {
        importErrorMessage.value = t("notations.packageImportError", { message: result.message })
      }
      return
    }

    importStatusMessage.value = null
    await router.push({ name: "notation-editor", params: { id: result.notationId } })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    importStatusMessage.value = null
    importErrorMessage.value = t("notations.packageImportError", { message })
  } finally {
    isImportingNotation.value = false
  }
}

async function confirmIconResolve(remap: Record<string, string>): Promise<void> {
  if (!hasGrant("notation.import")) {
    cancelResolve()
    return
  }
  const document = applyRemap(remap)
  isImportingNotation.value = true
  importStatusMessage.value = t("notations.packageImportProcessing")
  try {
    const result = await uploadNotationExportDocument(document)
    if (!result.ok) {
      importStatusMessage.value = null
      importErrorMessage.value = t("notations.packageImportError", { message: result.message })
      return
    }
    importStatusMessage.value = null
    await router.push({ name: "notation-editor", params: { id: result.notationId } })
  } finally {
    isImportingNotation.value = false
  }
}

const releaseNotes = computed(() => {
  const escapedVersion = appVersion.replace(/\./g, "\\.")
  const sectionPattern = new RegExp(`## \\[${escapedVersion}\\][^\\n]*\\n([\\s\\S]*?)(?=\\n## \\[|$)`)
  const match = changelogRaw.value.match(sectionPattern)
  if (!match?.[1]) return [] as string[]

  return match[1]
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2))
})
</script>

<template>
  <MainLayout>
    <template #header>
      <AppHeader />
    </template>
    <template #default>
      <div class="dashboard" :aria-busy="isImportingNotation || undefined">
        <input
          ref="notationPackageInputRef"
          class="dashboard__package-input"
          type="file"
          accept=".json,application/json"
          @change="onNotationPackageSelected"
        />
        <div v-if="importErrorMessage" class="dashboard__import-error">{{ importErrorMessage }}</div>
        <div v-if="isImportingNotation" class="dashboard__busy">
          <UiIcon name="sync" class="dashboard__busy-icon spin" />
          <p class="dashboard__busy-message">
            {{ importStatusMessage || t("notations.packageImporting") }}
          </p>
        </div>
        <section class="hero">
          <div class="hero__content">
            <h1 class="hero__greeting">
              {{ greeting }}<span class="hero__name">, {{ userDisplayName }}</span>
            </h1>
          </div>
          <div class="hero__stats">
            <button
              v-for="card in statCards"
              :key="card.key"
              type="button"
              class="stat-card"
              :style="{ '--stat-color': card.color }"
              @click="goTo(card.route)"
            >
              <div class="stat-card__icon-wrap">
                <UiIcon :name="card.icon" class="stat-card__icon" />
              </div>
              <div class="stat-card__data">
                <span class="stat-card__value" :class="{ 'stat-card__value--loading': isLoading }">
                  {{ isLoading ? t("common.loadingDash") : card.value }}
                </span>
                <span class="stat-card__label">{{ card.label }}</span>
              </div>
            </button>
          </div>
          <div class="hero__decoration">
            <div class="hero__orb hero__orb--1" />
            <div class="hero__orb hero__orb--2" />
            <div class="hero__orb hero__orb--3" />
          </div>
        </section>

        <div class="main-grid">
          <div class="main-grid__left">
            <section v-if="quickActions.length > 0" class="section section--compact">
              <div class="section__header">
                <UiIcon name="bolt" class="section__icon" />
                <h2 class="section__title">{{ t("home.sectionQuickActions") }}</h2>
              </div>
              <div class="actions-grid">
                <button
                  v-for="action in quickActions"
                  :key="action.key"
                  type="button"
                  class="action-btn"
                  :style="{ '--action-color': action.color }"
                  :disabled="isImportingNotation"
                  @click="handleQuickAction(action)"
                >
                  <span class="action-btn__icon-wrap">
                    <UiIcon :name="action.icon" class="action-btn__icon" />
                  </span>
                  <span class="action-btn__label">{{ action.label }}</span>
                </button>
              </div>
            </section>

            <section class="section">
              <div class="section__header">
                <UiIcon name="favorite_fill" class="section__icon" />
                <h2 class="section__title">{{ t("home.sectionFavorites") }}</h2>
              </div>
              <div v-if="isFavoritesLoading" class="skeleton-list">
                <div v-for="i in 3" :key="i" class="skeleton-item" />
              </div>
              <EmptyState
                v-else-if="favoriteDiagrams.length === 0"
                variant="compact"
                icon="favorite_border"
                :title="t('home.sectionNoFavorites')"
              />
              <div v-else class="entity-list">
                <CompactEntityRow
                  v-for="item in favoriteDiagrams"
                  :key="item.id"
                  :id="item.id"
                  :name="item.name"
                  :version="item.version"
                  :meta="diagramMeta(item)"
                  @click="openDiagram(item)"
                />
              </div>
            </section>

            <section class="section">
              <div class="section__header">
                <UiIcon name="dashboard" class="section__icon" />
                <h2 class="section__title">{{ t("home.sectionRecentDiagrams") }}</h2>
              </div>
              <div v-if="isLoading" class="skeleton-list">
                <div v-for="i in 3" :key="i" class="skeleton-item" />
              </div>
              <EmptyState
                v-else-if="recentDiagrams.length === 0"
                variant="compact"
                icon="folder_off"
                :title="t('home.sectionNoDiagrams')"
              />
              <div v-else class="entity-list">
                <CompactEntityRow
                  v-for="item in recentDiagrams"
                  :key="item.id"
                  :id="item.id"
                  :name="item.name"
                  :version="item.version"
                  :meta="diagramMeta(item)"
                  @click="openDiagram(item)"
                />
              </div>
            </section>
          </div>

          <div class="main-grid__right">
            <section class="section">
              <div class="section__header">
                <UiIcon name="lan" class="section__icon" />
                <h2 class="section__title">{{ t("home.sectionRecentModels") }}</h2>
                <button type="button" class="section__link" @click="goTo('models')">
                  {{ t("home.sectionAllModels") }}
                  <UiIcon name="arrow_forward" />
                </button>
              </div>
              <div v-if="isLoading" class="skeleton-list">
                <div v-for="i in 3" :key="i" class="skeleton-item" />
              </div>
              <EmptyState
                v-else-if="recentModels.length === 0"
                variant="compact"
                icon="folder_off"
                :title="t('home.sectionNoModels')"
              />
              <div v-else class="entity-list">
                <CompactEntityRow
                  v-for="item in recentModels"
                  :key="item.id"
                  :id="item.id"
                  :name="item.name"
                  :version="item.version"
                  :meta="formatRelativeDate(item.updatedAt)"
                  @click="router.push({ name: 'model-editor', params: { id: item.id } })"
                />
              </div>
            </section>

            <section class="section">
              <div class="section__header">
                <UiIcon name="forum" class="section__icon" />
                <h2 class="section__title">{{ t("home.sectionRecentComments") }}</h2>
              </div>
              <div v-if="isLoading" class="skeleton-list">
                <div v-for="i in 3" :key="i" class="skeleton-item" />
              </div>
              <EmptyState
                v-else-if="recentComments.length === 0"
                variant="compact"
                icon="forum"
                :title="t('home.sectionNoComments')"
              />
              <ul v-else class="comment-list">
                <li v-for="item in recentComments" :key="item.commentId">
                  <button type="button" class="comment-row" @click="openRecentComment(item)">
                    <span class="comment-row__head">
                      <span class="comment-row__author">{{ item.authorName }}</span>
                      <span class="comment-row__when">{{ formatRelativeDate(item.createdAt) }}</span>
                    </span>
                    <span class="comment-row__target">
                      <UiIcon name="device_hub" class="comment-row__diagram-icon" />
                      <span class="comment-row__diagram">{{ item.diagramName }}</span>
                      <span v-if="item.elementName" class="comment-row__element">{{ item.elementName }}</span>
                    </span>
                    <span class="comment-row__excerpt">{{ commentExcerpt(item.bodyMd) }}</span>
                  </button>
                </li>
              </ul>
            </section>

            <section v-if="hasGrant('notation.nav')" class="section">
              <div class="section__header">
                <UiIcon name="account_tree" class="section__icon" />
                <h2 class="section__title">{{ t("home.sectionRecentNotations") }}</h2>
                <button type="button" class="section__link" @click="goTo('notations')">
                  {{ t("home.sectionAllNotations") }}
                  <UiIcon name="arrow_forward" />
                </button>
              </div>
              <div v-if="isLoading" class="skeleton-list">
                <div v-for="i in 3" :key="i" class="skeleton-item" />
              </div>
              <EmptyState
                v-else-if="recentNotations.length === 0"
                variant="compact"
                icon="folder_off"
                :title="t('home.sectionNoNotations')"
              />
              <div v-else class="entity-list">
                <CompactEntityRow
                  v-for="item in recentNotations"
                  :key="item.id"
                  :id="item.id"
                  :name="item.name"
                  :version="item.version"
                  :meta="formatRelativeDate(item.updatedAt)"
                  @click="router.push({ name: 'notation-editor', params: { id: item.id } })"
                />
              </div>
            </section>
          </div>
        </div>

        <section class="section release-notes">
          <div class="section__header">
            <UiIcon name="new_releases" class="section__icon" />
            <h2 class="section__title">{{ t("home.sectionReleaseNotes", { version: appVersion }) }}</h2>
          </div>
          <ul v-if="releaseNotes.length > 0" class="release-notes__list">
            <li v-for="(item, index) in releaseNotes" :key="`${index}-${item}`" class="release-notes__item">
              {{ item }}
            </li>
          </ul>
          <EmptyState
            v-else
            variant="compact"
            icon="description"
            :title="t('home.sectionReleaseNotesEmpty')"
            class="section__empty--compact"
          />
        </section>

      </div>
    </template>
    <template #footer>
      <AppFooter />
    </template>
  </MainLayout>
  <NotationImportIconResolveDialog
    v-if="showIconResolve"
    :missing="missingIcons"
    @confirm="confirmIconResolve"
    @cancel="cancelResolve"
  />
</template>

<style scoped>
.dashboard {
  position: relative;
  padding: 28px 36px 36px;
  display: flex;
  flex-direction: column;
  gap: 24px;
  height: 100%;
  overflow-y: auto;
  background: var(--base-bg);
}

.dashboard__package-input {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.dashboard__import-error {
  padding: 14px 16px;
  border-radius: var(--radius);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 14px;
  border: 1px solid rgba(239, 68, 68, 0.2);
}

.dashboard__busy {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 32px 16px;
  background: color-mix(in srgb, var(--base-bg) 88%, transparent);
  text-align: center;
}

.dashboard__busy-icon {
  width: 28px;
  height: 28px;
}

.dashboard__busy-icon.spin {
  animation: dashboard-spin 1s linear infinite;
}

.dashboard__busy-message {
  margin: 0;
  max-width: 420px;
  font-size: 15px;
  font-weight: 500;
  color: var(--base-text);
}

@keyframes dashboard-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(-360deg);
  }
}

/* ── Hero ── */
.hero {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 22px 24px;
  min-height: 60px;
  border-radius: var(--radius);
  background: var(--surface);
  border: 1px solid var(--border);
  overflow: hidden;
  animation: slideUp 0.5s ease both;
}

.hero__content {
  position: relative;
  z-index: 1;
}

.hero__greeting {
  margin: 0;
  font-size: 26px;
  font-weight: 600;
  color: var(--base-text);
  letter-spacing: -0.02em;
  line-height: 1.2;
  overflow-wrap: anywhere;
}

.hero__name {
  display: inline;
  background: linear-gradient(135deg, var(--primary) 0%, #b06cff 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  overflow-wrap: anywhere;
}

.hero__stats {
  position: relative;
  z-index: 1;
  display: flex;
  gap: 10px;
  flex-shrink: 0;
}

.hero__decoration {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}

.hero__orb {
  position: absolute;
  border-radius: 50%;
  filter: blur(60px);
  opacity: 0.08;
}

.hero__orb--1 {
  width: 260px;
  height: 260px;
  background: var(--primary);
  right: -40px;
  top: -80px;
  animation: orbFloat1 12s ease-in-out infinite;
}

.hero__orb--2 {
  width: 180px;
  height: 180px;
  background: var(--accent);
  right: 160px;
  bottom: -60px;
  animation: orbFloat2 10s ease-in-out infinite;
}

.hero__orb--3 {
  width: 120px;
  height: 120px;
  background: #f472b6;
  right: 40%;
  top: -30px;
  animation: orbFloat3 14s ease-in-out infinite;
}

@keyframes orbFloat1 {
  0%, 100% { transform: translate(0, 0) scale(1); }
  50% { transform: translate(-20px, 15px) scale(1.1); }
}

@keyframes orbFloat2 {
  0%, 100% { transform: translate(0, 0) scale(1); }
  50% { transform: translate(15px, -10px) scale(0.9); }
}

@keyframes orbFloat3 {
  0%, 100% { transform: translate(0, 0); }
  50% { transform: translate(10px, 8px); }
}

/* ── Stat tiles ── */
.stat-card {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 132px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  cursor: pointer;
  text-align: left;
  transition: all 0.25s ease;
}

.stat-card:hover {
  border-color: var(--stat-color);
  box-shadow: 0 4px 16px color-mix(in srgb, var(--stat-color) 12%, transparent);
  transform: translateY(-2px);
}

.stat-card__icon-wrap {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--stat-color) 10%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.stat-card__icon {
  width: 22px;
  height: 22px;
  color: var(--stat-color);
}

.stat-card__data {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.stat-card__value {
  font-size: 26px;
  font-weight: 700;
  color: var(--base-text);
  letter-spacing: -0.03em;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.stat-card__value--loading {
  color: var(--text-subtle);
}

.stat-card__label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-muted);
  margin-top: 3px;
}

/* ── Main Grid ── */
.main-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  align-items: start;
  animation: slideUp 0.5s ease 0.16s both;
}

.main-grid__left,
.main-grid__right {
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
}

/* ── Section ── */
.section {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 20px;
  display: flex;
  flex-direction: column;
}

.section--compact {
  padding: 16px 20px;
}

.section__header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
}

.section__icon {
  width: 18px;
  height: 18px;
  color: var(--text-subtle);
}

.section__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--base-text);
  letter-spacing: -0.01em;
}

.section__link {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--primary);
  background: none;
  border: none;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 6px;
  transition: background 0.15s;
}

.section__link:hover {
  background: var(--primary-soft);
}

.section__link .ui-icon {
  width: 14px;
  height: 14px;
}

.section__empty--compact {
  padding: 8px 0 2px;
}

.release-notes {
  padding: 18px 20px;
}

.release-notes__list {
  margin: 0;
  padding: 0 0 0 18px;
  display: grid;
  gap: 8px;
}

.release-notes__item {
  font-size: 13px;
  color: var(--text-muted);
  line-height: 1.4;
}

/* ── Entity List ── */
.entity-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* ── Recent comments ── */
.comment-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.comment-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  text-align: left;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.comment-row:hover {
  background: var(--surface-strong);
  border-color: var(--primary);
}

.comment-row__head {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.comment-row__author {
  font-size: 13px;
  font-weight: 600;
  color: var(--base-text);
}

.comment-row__when {
  font-size: 11px;
  color: var(--text-subtle);
  margin-left: auto;
  white-space: nowrap;
}

.comment-row__target {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  font-size: 12px;
  color: var(--text-muted);
}

.comment-row__diagram-icon {
  width: 13px;
  height: 13px;
  flex-shrink: 0;
}

.comment-row__diagram {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.comment-row__element {
  color: var(--text-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.comment-row__excerpt {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-muted);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* ── Quick Actions ── */
.actions-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.action-btn {
  width: 76px;
  height: 76px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 6px 4px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-muted);
  cursor: pointer;
  transition: all 0.2s ease;
  text-align: center;
}

.action-btn:hover:not(:disabled) {
  border-color: var(--action-color);
  background: color-mix(in srgb, var(--action-color) 6%, var(--surface));
  box-shadow: 0 4px 16px color-mix(in srgb, var(--action-color) 12%, transparent);
  transform: translateY(-2px);
}

.action-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.action-btn__icon-wrap {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--action-color) 12%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.action-btn__icon {
  width: 16px;
  height: 16px;
  color: var(--action-color);
}

.action-btn__label {
  font-size: 10px;
  font-weight: 500;
  line-height: 1.25;
  color: var(--base-text);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* ── Skeletons ── */
.skeleton-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skeleton-item {
  height: 56px;
  border-radius: var(--radius-sm);
  background: linear-gradient(90deg, var(--surface-strong) 25%, var(--surface-muted) 50%, var(--surface-strong) 75%);
  background-size: 400% 100%;
  animation: shimmer 1.8s ease infinite;
}

.skeleton-item--sm {
  height: 40px;
}

@keyframes shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

@keyframes slideUp {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* ── Responsive ── */
@media (max-width: 1100px) {
  .hero {
    flex-direction: column;
    align-items: stretch;
  }

  .hero__stats {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
  }

  .main-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .dashboard {
    padding: 16px;
  }

  .hero__greeting {
    font-size: 20px;
  }
}
</style>
