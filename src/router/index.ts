import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '../composables/useAuth'
import { useFeatureGrants } from '../composables/useFeatureGrants'
import { canViewAdminPanel } from '../composables/usePermissions'
import { resolveLoginRedirect } from './resolveLoginRedirect'
import './types'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('../views/LoginView.vue'),
      meta: { requiresAuth: false },
    },
    {
      path: '/auth/oidc/callback',
      name: 'oidc-callback',
      component: () => import('../views/OidcCallbackView.vue'),
      meta: { requiresAuth: false },
    },
    {
      path: '/auth/oidc/link-callback',
      name: 'oidc-link-callback',
      component: () => import('../views/OidcLinkCallbackView.vue'),
      meta: { requiresAuth: false },
    },
    {
      path: '/admin',
      component: () => import('../layouts/AdminLayout.vue'),
      meta: { requiresAdminPanel: true },
      children: [
        {
          path: '',
          redirect: { name: 'admin-users' },
        },
        {
          path: 'users',
          name: 'admin-users',
          component: () => import('../views/AdminUsersView.vue'),
        },
        {
          path: 'deleted',
          name: 'admin-deleted',
          component: () => import('../views/AdminDeletedView.vue'),
        },
        {
          path: 'audit',
          name: 'admin-audit',
          component: () => import('../views/AdminAuditView.vue'),
        },
        {
          path: 'diagram-locks',
          name: 'admin-diagram-locks',
          component: () => import('../views/AdminDiagramLocksView.vue'),
        },
        {
          path: 'icons',
          name: 'admin-icons',
          component: () => import('../views/AdminIconsView.vue'),
        },
        {
          path: 'role-grants',
          name: 'admin-role-grants',
          component: () => import('../views/AdminRoleGrantsView.vue'),
        },
      ],
    },
    {
      path: '/profile',
      name: 'profile',
      component: () => import('../views/UserProfileView.vue'),
    },
    {
      path: '/models',
      name: 'models',
      component: () => import('../views/ModelsView.vue'),
    },
    {
      path: '/models/:id',
      name: 'model-editor',
      component: () => import('../features/models/ModelEditor.vue'),
    },
    {
      path: '/models/:id/compare',
      name: 'model-visual-compare',
      component: () => import('../views/ModelVisualCompareView.vue'),
      meta: { requiresFeatureGrant: 'model.compareVersions' },
    },
    {
      path: '/models/:id/diagram-compare',
      name: 'diagram-versions-compare',
      component: () => import('../views/DiagramVersionsCompareView.vue'),
      meta: { requiresFeatureGrant: 'model.compareVersions' },
    },
    {
      path: '/models/:id/relation-matrix',
      name: 'model-relation-matrix',
      component: () => import('../views/ModelRelationMatrixView.vue'),
      meta: { requiresFeatureGrant: 'model.relationMatrix' },
    },
    {
      path: '/models/:id/validation',
      name: 'model-validation',
      component: () => import('../views/ModelValidationView.vue'),
    },
    {
      path: '/notations',
      name: 'notations',
      component: () => import('../views/NotationsView.vue'),
      meta: { requiresFeatureGrant: 'notation.nav' },
    },
    {
      path: '/types',
      name: 'types',
      component: () => import('../views/TypesView.vue'),
      meta: { requiresFeatureGrant: 'type.nav' },
    },
    {
      path: '/shapes',
      name: 'shapes',
      component: () => import('../views/ShapesView.vue'),
      meta: { requiresFeatureGrant: 'shape.nav' },
    },
    {
      path: '/validation-scripts',
      name: 'validation-scripts',
      component: () => import('../views/ValidationScriptsView.vue'),
      meta: { requiresFeatureGrant: 'validationScript.nav' },
    },
    {
      path: '/notations/:id',
      name: 'notation-editor',
      component: () => import('../features/notations/NotationEditorPage.vue'),
      meta: { requiresFeatureGrant: 'notation.nav' },
    },
    {
      path: '/docs',
      redirect: '/docs/overview',
      meta: { requiresAuth: false },
    },
    {
      path: '/docs/:section',
      name: 'docs-section',
      component: () => import('../views/DocsView.vue'),
      meta: { requiresAuth: false },
    },
    {
      path: '/',
      name: 'root',
      redirect: () => {
        const { isAuthenticated } = useAuth()
        if (isAuthenticated.value) {
          return { name: 'home' }
        }
        const siteUrl = (import.meta.env.VITE_SITE_URL || '').trim()
        if (siteUrl) {
          window.location.replace(siteUrl)
          return { name: 'home' }
        }
        return { name: 'home' }
      },
      meta: { requiresAuth: false },
    },
    {
      path: '/landing',
      redirect: '/',
    },
    {
      path: '/wiki',
      name: 'wiki',
      component: () => import('../views/WikiView.vue'),
      meta: { requiresFeatureGrant: 'model.wiki.create' },
    },
    {
      path: '/home',
      name: 'home',
      component: () => import('../views/HomeView.vue'),
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      redirect: { name: 'home' },
    },
  ],
})

router.beforeEach(async to => {
  const { isAuthenticated, currentUser, loadCurrentUser } = useAuth()

  if (to.meta.requiresAuth === false) {
    if (to.name === 'login') {
      const returnUrl = typeof to.query.returnUrl === 'string' ? to.query.returnUrl : null
      const decision = await resolveLoginRedirect({
        isAuthenticated: isAuthenticated.value,
        returnUrl,
        loadCurrentUser,
        isStillAuthenticated: () => isAuthenticated.value,
      })
      if (decision.type === 'return') {
        window.location.replace(decision.url)
        return false
      }
      if (decision.type === 'home') {
        return { name: 'home' }
      }
      return true
    }
    return true
  }

  if (!isAuthenticated.value) {
    const redirect = to.fullPath
    if (!redirect.startsWith('/login')) {
      return { name: 'login', query: { redirect } }
    }
    return { name: 'login' }
  }

  if (to.meta.requiresAdminPanel === true) {
    const currentUserId = currentUser.value?.id
    if (!currentUserId) {
      return { name: 'home' }
    }

    const allowed = await canViewAdminPanel(currentUserId)
    if (!allowed) {
      return { name: 'home' }
    }
  }

  const requiredGrant = to.meta.requiresFeatureGrant
  if (requiredGrant) {
    const { hasGrant } = useFeatureGrants()
    if (!hasGrant(requiredGrant)) {
      return { name: 'home' }
    }
  }

  return true
})

export default router
