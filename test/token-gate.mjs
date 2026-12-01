export const REQUIRED_TOKEN_ROLES = Object.freeze([
  'background', 'mainBackground', 'composer', 'border', 'primaryText', 'secondaryText', 'accent',
])

export const OPTIONAL_TOKEN_ROLES = Object.freeze([
  'userBubble', 'assistantCard', 'tertiaryText', 'caption', 'success', 'error',
])

export function requiredTokenRoleMatches(roleMatches, optionalRoles = OPTIONAL_TOKEN_ROLES) {
  const optional = new Set(optionalRoles)
  if (!REQUIRED_TOKEN_ROLES.every(role => roleMatches[role] === true)) return false
  return Object.entries(roleMatches).every(([role, passed]) =>
    optional.has(role) ? passed !== false : passed === true)
}
