<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { useAuth } from "../../composables/useAuth";
import { useEntityList, type EntityListConfig } from "../../composables/useEntityList";
import { useModelFavorites } from "../../composables/useModelFavorites";
import { MAX_PINNED_MODELS, useModelPins } from "../../composables/useModelPins";
import { getUserDisplayName } from "../../utils/userDisplay";
import { resolveOwnerLabel } from "../../utils/resolveOwnerNames";
import { canEditByAccessPermission, toAccessLabel } from "../../utils/accessPermission";
import type { VersionedEntity } from "../../types/entities";
import type { ShareResourceType } from "../../types/api";
import ListHeader from "../list/ListHeader.vue";
import EntityCard from "../cards/EntityCard.vue";
import CardSkeleton from "../cards/CardSkeleton.vue";
import EmptyState from "../list/EmptyState.vue";
import EntityCreateModal from "../modals/EntityCreateModal.vue";
import EntityDeleteModal from "../modals/EntityDeleteModal.vue";
import EntityRenameModal from "../modals/EntityRenameModal.vue";
import ShareAccessModal from "../modals/ShareAccessModal.vue";
import BaseModal from "../modals/BaseModal.vue";
import IconPicker from "../forms/IconPicker.vue";
import VersionTreeModal from "../modals/VersionTreeModal.vue";
import ToggleSwitch from "../forms/ToggleSwitch.vue";
import AppAlert from "@/components/ui/AppAlert.vue";

const FAVORITES_ONLY_STORAGE_KEY = "warchi.models.favoritesOnly";

function readFavoritesOnlyPref(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(FAVORITES_ONLY_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

const props = withDefaults(defineProps<{
  entityListConfig: EntityListConfig<VersionedEntity & { attrs?: string | null }>
  editorRouteName: string
  i18nPrefix: string
  icon: string
  resourceType: ShareResourceType
  /** Показывать кнопку «Дерево версий» на карточках (для моделей). */
  showVersionTree?: boolean
  /** Показывать кнопку создания версии на базе выбранной (для моделей). */
  showCreateFromVersionButton?: boolean
  /** Показывать кнопку создания сущности в тулбаре. */
  canCreate?: boolean
  /** Показывать кнопку экспорта на карточках. */
  canExport?: boolean
  /** Карточка импорта ZIP-пакета (создаёт новую модель). */
  canImportPackage?: boolean
  /** Ошибка последнего действия (например, экспорт). */
  actionErrorMessage?: string | null
  /** Статус импорта пакета (прогресс / успех). */
  actionStatusMessage?: string | null
  /** Долгая операция (импорт пакета) — блокирует каталог и скрывает empty state. */
  actionBusy?: boolean
  /** Скрывать поиск и счётчик (каталог моделей для ролей без model.create). */
  showSearch?: boolean
  /** Разрешать переименование выбранной сущности (для моделей — грант model.create). */
  canRename?: boolean
  /** Разрешать удаление выбранной сущности (для моделей — грант model.create). */
  canDelete?: boolean
  /** Избранные модели по имени + фильтр «только избранные». */
  enableFavorites?: boolean
  /** Закреплённые модели в начале списка. */
  enablePins?: boolean
  /** Кнопка закрепления. Бейдж виден всем, когда enablePins. */
  canPin?: boolean
}>(), {
  showSearch: true,
  enableFavorites: false,
  enablePins: false,
  canPin: false,
  actionErrorMessage: undefined,
  actionStatusMessage: undefined,
});

const canCreateEntity = computed(() => props.canCreate !== false);

const emit = defineEmits<{
  export: [item: VersionedEntity]
  importPackage: []
}>();

const router = useRouter();
const { t, locale } = useI18n();
const { currentUser } = useAuth();

const {
  ownerEmails,
  isLoading,
  errorMessage,
  searchQuery,
  filteredItems,
  itemCount,
  showCreateModal,
  newItemName,
  newItemVersion,
  sourceVersionId,
  sourceVersions,
  isCreating,
  createError,
  showDeleteModal,
  itemToDelete,
  isDeleting,
  deleteError,
  showRenameModal,
  renameName,
  renameError,
  isRenaming,
  openCreateModal,
  openCreateModalFromVersion,
  closeCreateModal,
  openDeleteModal,
  closeDeleteModal,
  openRenameModal,
  closeRenameModal,
  renameItem,
  getSelectedItem,
  handleVersionChange,
  createItem,
  deleteItem,
  showIconModal,
  iconPickerValue,
  isUpdatingIcon,
  iconUpdateError,
  openIconModal,
  closeIconModal,
  submitIconChange
} = useEntityList(props.entityListConfig);

const {
  isFavorite: isModelFavorite,
  loadFavorites: loadModelFavorites,
  toggleFavorite: toggleModelFavorite,
} = useModelFavorites();

const {
  isPinned: isModelPinned,
  pinIndex,
  loadPinnedModels,
  togglePin,
} = useModelPins();

const favoritesOnly = ref(props.enableFavorites ? readFavoritesOnlyPref() : false);

watch(favoritesOnly, value => {
  if (!props.enableFavorites || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FAVORITES_ONLY_STORAGE_KEY, value ? "1" : "0");
  } catch {
    /* ignore quota / private mode */
  }
});

function withPinsFirst<G extends { name: string }>(items: G[]): G[] {
  if (!props.enablePins) return items;
  return [...items].sort((a, b) => pinRank(a) - pinRank(b));
}

function pinRank(group: { name: string }): number {
  const index = pinIndex(group.name);
  return index >= 0 ? index : Number.MAX_SAFE_INTEGER;
}

const displayedItems = computed(() => {
  const items = filteredItems.value;
  if (props.enableFavorites && favoritesOnly.value) {
    return withPinsFirst(items.filter(group => isModelFavorite(group.name)));
  }
  if (!props.enableFavorites && !props.enablePins) return items;
  if (!props.enablePins) {
    const favorites: typeof items = [];
    const rest: typeof items = [];
    for (const group of items) {
      if (isModelFavorite(group.name)) favorites.push(group);
      else rest.push(group);
    }
    return [...favorites, ...rest];
  }
  const pinned: typeof items = [];
  const favorites: typeof items = [];
  const rest: typeof items = [];
  for (const group of items) {
    if (isModelPinned(group.name)) pinned.push(group);
    else if (props.enableFavorites && isModelFavorite(group.name)) favorites.push(group);
    else rest.push(group);
  }
  return [...withPinsFirst(pinned), ...favorites, ...rest];
});

onMounted(() => {
  if (props.enableFavorites) {
    void loadModelFavorites();
  }
  if (props.enablePins) {
    void loadPinnedModels();
  }
});

async function handleToggleFavorite(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}) {
  const selected = getSelectedItem(group);
  if (!selected) return;
  await toggleModelFavorite(selected.id, group.name);
}

const pinError = ref<string | null>(null);

async function handleTogglePin(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}) {
  if (!props.canPin) return;
  pinError.value = null;
  const result = await togglePin(group.name);
  if (!result.ok && result.reason === "limit") {
    pinError.value = t(`${props.i18nPrefix}.pinLimitReached`, { count: MAX_PINNED_MODELS });
  } else if (!result.ok) {
    pinError.value = t(`${props.i18nPrefix}.pinFailed`);
  }
}

async function handleRenameSubmit() {
  await renameItem();
  if (props.enableFavorites && !renameError.value) {
    await loadModelFavorites();
  }
  if (props.enablePins && !renameError.value) {
    await loadPinnedModels();
  }
}

function parseIconFromAttrs(attrs: string | null | undefined): string | undefined {
  if (attrs == null) return undefined;
  try {
    const parsed = JSON.parse(attrs) as { icon?: string };
    const v = parsed?.icon;
    return typeof v === "string" && v.trim() ? v : undefined;
  } catch {
    return undefined;
  }
}

const canChangeIcon = !!props.entityListConfig.buildUpdateAttrsRequest;

const openEntity = (id: string) => {
  router.push({ name: props.editorRouteName, params: { id } });
};

const handleCreate = () => {
  if (currentUser.value) {
    createItem(currentUser.value.id, getUserDisplayName(currentUser.value, t("common.unknownUser")));
  }
};

const showShareModal = ref(false);
const shareTargetId = ref<string | null>(null);

const openShareModal = (item: VersionedEntity) => {
  shareTargetId.value = item.id;
  showShareModal.value = true;
};

const showVersionTreeModal = ref(false);
const versionTreeGroup = ref<{
  name: string
  versions: (VersionedEntity & { sourceId?: string | null })[]
} | null>(null);

function openVersionTreeModal(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}) {
  versionTreeGroup.value = { name: group.name, versions: group.versions };
  showVersionTreeModal.value = true;
}

function closeVersionTreeModal() {
  showVersionTreeModal.value = false;
  versionTreeGroup.value = null;
}

function openEntityFromVersionTree(id: string) {
  openEntity(id);
}

function handleCreateFromSelectedVersion(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}) {
  const selected = getSelectedItem(group);
  if (!selected) return;
  openCreateModalFromVersion(selected);
}

function canEditSelected(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}): boolean {
  const selected = getSelectedItem(group);
  if (!selected) return false;
  return canEditByAccessPermission(selected);
}

function canShareSelected(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}): boolean {
  const selected = getSelectedItem(group);
  if (!selected) return false;
  return selected.accessPermission === "OWNER" || selected.accessPermission === "ADMIN";
}

function canDeleteSelected(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}): boolean {
  return props.canDelete !== false && canEditSelected(group);
}

function canRenameSelected(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}): boolean {
  return props.canRename !== false && canEditSelected(group);
}

function handleDelete(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}) {
  const selected = getSelectedItem(group);
  if (!selected || !canDeleteSelected(group)) return;
  openDeleteModal(selected);
}

function handleRename(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}) {
  const selected = getSelectedItem(group);
  if (!selected || !canRenameSelected(group)) return;
  openRenameModal(selected);
}

function ownerLabelFor(
  ownerId: string | null | undefined,
  ownerEmail?: string | null,
  ownerDisplayName?: string | null
): string {
  return resolveOwnerLabel(
    ownerEmails.value,
    ownerId,
    currentUser.value,
    t("common.unknownUser"),
    ownerEmail,
    ownerDisplayName
  );
}

function formatDeleteEntityName(item: VersionedEntity | null): string {
  if (!item) return "";
  return `${item.name} v${item.version} — ${ownerLabelFor(item.ownerId, item.ownerEmail, item.ownerDisplayName)}`;
}

const exportTitle = computed(() => {
  if (props.i18nPrefix === "models") return t("toolbar.exportModelPackage");
  if (props.i18nPrefix === "notations") return t("toolbar.exportNotation");
  return t("common.export");
});

function handleExport(group: {
  name: string
  versions: (VersionedEntity & { attrs?: string | null; sourceId?: string | null })[]
}) {
  const selected = getSelectedItem(group);
  if (!selected) return;
  emit("export", selected);
}
</script>

<template>
  <main class="home">
    <header class="home-header">
      <div class="catalog-toolbar">
        <div class="catalog-toolbar__actions">
          <AppTooltip
            v-if="canCreateEntity"
            :text="t(`${i18nPrefix}.createDescription`)"
            placement="bottom"
          >
            <button
              type="button"
              class="btn btn--secondary btn--xs btn--toolbar"
              @click="openCreateModal"
            >
              <UiIcon name="add" />
              <span>{{ t(`${i18nPrefix}.createTitle`) }}</span>
            </button>
          </AppTooltip>
          <AppTooltip
            v-if="canImportPackage"
            :text="t(`${i18nPrefix}.packageImportDescription`)"
            placement="bottom"
          >
            <button
              type="button"
              class="btn btn--secondary btn--xs btn--toolbar"
              :disabled="actionBusy"
              @click="emit('importPackage')"
            >
              <UiIcon name="upload" />
              <span>{{ t(`${i18nPrefix}.packageImportTitle`) }}</span>
            </button>
          </AppTooltip>
        </div>
        <div class="catalog-toolbar__filters">
          <ToggleSwitch
            v-if="enableFavorites"
            v-model="favoritesOnly"
            class="catalog-toolbar__favorites-switch"
          >
            {{ t(`${i18nPrefix}.favoritesOnly`) }}
          </ToggleSwitch>
          <ListHeader
            v-if="showSearch"
            v-model="searchQuery"
            class="catalog-toolbar__search"
            :placeholder="t(`${i18nPrefix}.searchPlaceholder`)"
            :count="enableFavorites ? undefined : itemCount"
            :loading="isLoading || actionBusy"
          />
        </div>
      </div>
    </header>

    <div
      v-if="actionErrorMessage || pinError || (actionStatusMessage && !actionBusy)"
      class="catalog-banners"
    >
      <AppAlert v-if="actionErrorMessage" type="error" :message="actionErrorMessage" />
      <AppAlert v-if="pinError" type="error" :message="pinError" />
      <AppAlert
        v-if="actionStatusMessage && !actionBusy"
        type="info"
        :message="actionStatusMessage"
      />
    </div>

    <section class="model-grid" :aria-busy="actionBusy || undefined">
      <div v-if="actionBusy" class="catalog-busy">
        <UiIcon name="sync" class="catalog-busy__icon spin" />
        <p class="catalog-busy__message">
          {{ actionStatusMessage || t(`${i18nPrefix}.packageImporting`) }}
        </p>
      </div>
      <CardSkeleton v-else-if="isLoading" :count="4" />
      <AppAlert v-else-if="errorMessage" type="error" :message="errorMessage" />
      <EmptyState
        v-else-if="displayedItems.length === 0"
        :title="t(`${i18nPrefix}.notFoundTitle`)"
        :description="t(`${i18nPrefix}.notFoundDescription`)"
        :icon="searchQuery || favoritesOnly ? 'search' : icon"
      />

      <EntityCard
        v-for="group in actionBusy ? [] : displayedItems"
        :id="getSelectedItem(group)?.id || group.name"
        :key="group.name"
        :name="group.name"
        :version="getSelectedItem(group)?.version || ''"
        :versions="group.versions.map((item) => item.version)"
        :owner-email="ownerLabelFor(getSelectedItem(group)?.ownerId, getSelectedItem(group)?.ownerEmail, getSelectedItem(group)?.ownerDisplayName)"
        :access-label="toAccessLabel(getSelectedItem(group)?.accessPermission, locale)"
        :can-share="canShareSelected(group)"
        :can-export="canExport"
        :export-title="exportTitle"
        :can-delete="canDeleteSelected(group)"
        :can-rename="canRenameSelected(group)"
        :updated-at="getSelectedItem(group)?.updatedAt"
        :icon="canChangeIcon ? (parseIconFromAttrs(getSelectedItem(group)?.attrs) ?? icon) : undefined"
        :can-change-icon="canChangeIcon && canEditSelected(group)"
        :show-version-tree-button="showVersionTree"
        :show-create-from-version-button="showCreateFromVersionButton"
        :version-tree-i18n-prefix="showVersionTree ? i18nPrefix : undefined"
        :show-favorite="enableFavorites"
        :is-favorite="enableFavorites && isModelFavorite(group.name)"
        :show-pin="enablePins"
        :can-pin="canPin"
        :is-pinned="enablePins && isModelPinned(group.name)"
        :pinned-label="t(`${i18nPrefix}.pinnedBadge`)"
        :pin-title="t(`${i18nPrefix}.pin`)"
        :unpin-title="t(`${i18nPrefix}.unpin`)"
        @click="getSelectedItem(group) && openEntity(getSelectedItem(group)!.id)"
        @delete="handleDelete(group)"
        @rename="handleRename(group)"
        @share="getSelectedItem(group) && openShareModal(getSelectedItem(group)!)"
        @export="handleExport(group)"
        @show-version-tree="openVersionTreeModal(group)"
        @create-from-version="handleCreateFromSelectedVersion(group)"
        @version-change="handleVersionChange(group.name, $event)"
        @change-icon="getSelectedItem(group) && openIconModal(getSelectedItem(group)!)"
        @toggle-favorite="handleToggleFavorite(group)"
        @toggle-pin="handleTogglePin(group)"
      >
        <template v-if="!canChangeIcon" #icon>
          <UiIcon :name="icon" :alt="t(`${i18nPrefix}.entityName`)" />
        </template>
      </EntityCard>
    </section>

    <EntityCreateModal
      v-if="showCreateModal"
      v-model:name="newItemName"
      v-model:version="newItemVersion"
      v-model:source-version-id="sourceVersionId"
      :title="t(`${i18nPrefix}.createTitle`)"
      :name-label="t('common.name')"
      :name-placeholder="t(`${i18nPrefix}.namePlaceholder`)"
      :version-label="t('common.version')"
      version-placeholder="1.0.0"
      :name-id="`${i18nPrefix}-name`"
      :version-id="`${i18nPrefix}-version`"
      :source-versions="sourceVersions"
      :source-empty-label="t(`${i18nPrefix}.emptySourceVersion`)"
      :is-submitting="isCreating"
      :error="createError"
      @close="closeCreateModal"
      @submit="handleCreate"
    />

    <EntityDeleteModal
      v-if="showDeleteModal"
      :title="t(`${i18nPrefix}.deleteTitle`)"
      :entity-label="t(`${i18nPrefix}.entityLabelAccusative`)"
      :entity-name="formatDeleteEntityName(itemToDelete)"
      :is-deleting="isDeleting"
      :error="deleteError"
      @close="closeDeleteModal"
      @confirm="deleteItem"
    />

    <EntityRenameModal
      v-if="showRenameModal"
      :title="t(`${i18nPrefix}.renameTitle`)"
      :name="renameName"
      :is-renaming="isRenaming"
      :error="renameError"
      :name-placeholder="t(`${i18nPrefix}.namePlaceholder`)"
      @close="closeRenameModal"
      @submit="handleRenameSubmit"
      @update:name="renameName = $event"
    />

    <ShareAccessModal
      v-if="showShareModal && shareTargetId"
      :title="t(`${i18nPrefix}.accessTitle`)"
      :resource-type="resourceType"
      :resource-id="shareTargetId"
      @close="showShareModal = false; shareTargetId = null"
    />

    <VersionTreeModal
      v-if="showVersionTreeModal && versionTreeGroup"
      :group-name="versionTreeGroup.name"
      :items="versionTreeGroup.versions"
      :i18n-prefix="i18nPrefix"
      @close="closeVersionTreeModal"
      @open="openEntityFromVersionTree"
    />

    <BaseModal
      v-if="showIconModal"
      :title="t('common.changeIcon')"
      max-width="420px"
      @close="closeIconModal"
    >
      <div class="icon-modal__body">
        <label class="icon-modal__label">{{ t("types.icon") }}</label>
        <IconPicker v-model="iconPickerValue" />
        <p v-if="iconUpdateError" class="icon-modal__error">{{ iconUpdateError }}</p>
      </div>
      <template #footer>
        <button type="button" class="btn btn--secondary" @click="closeIconModal">
          {{ t("common.cancel") }}
        </button>
        <button
          type="button"
          class="btn btn--primary"
          :disabled="isUpdatingIcon"
          @click="submitIconChange"
        >
          {{ isUpdatingIcon ? t("common.saving") : t("common.save") }}
        </button>
      </template>
    </BaseModal>
  </main>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding: 32px;
  color: var(--base-text);
  background: var(--base-bg);
  height: 100%;
  overflow: hidden;
}

.home-header {
  flex-shrink: 0;
  margin-bottom: 24px;
}

.catalog-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.catalog-toolbar__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.catalog-toolbar__filters {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 16px;
  flex: 1;
  min-width: 220px;
  flex-wrap: wrap;
}

.catalog-toolbar__favorites-switch {
  flex-shrink: 0;
  white-space: nowrap;
}

.catalog-toolbar__search {
  flex: 1;
  min-width: 180px;
  display: flex;
  justify-content: flex-end;
}

.model-grid {
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 16px;
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  margin: -8px;
}

.catalog-banners {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
}

.catalog-busy {
  width: 100%;
  min-height: 280px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 32px 16px;
  color: var(--text-muted);
  text-align: center;
}

.catalog-busy__icon {
  width: 28px;
  height: 28px;
}

.catalog-busy__icon.spin {
  animation: catalog-spin 1s linear infinite;
}

@keyframes catalog-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(-360deg);
  }
}

.catalog-busy__message {
  margin: 0;
  max-width: 420px;
  font-size: 15px;
  font-weight: 500;
  color: var(--base-text);
}

.icon-modal__body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.icon-modal__label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-muted);
}

.icon-modal__error {
  margin: 0;
  font-size: 13px;
  color: var(--danger);
}
</style>
