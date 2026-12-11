const AppError = require('../utils/AppError');

/**
 * Role-Based Access Control (RBAC) middleware.
 * Allows access only if req.user.role is included in allowedRoles.
 *
 * Example: router.get('/admin', protect, authorizeRoles('admin'), handler)
 */
function authorizeRoles(...allowedRoles) {
  return function roleGuard(req, res, next) {
    if (!req.user) {
      return next(new AppError('Authentication required before role check.', 401));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          `Access denied. Role '${req.user.role}' is not authorized for this resource.`,
          403
        )
      );
    }

    return next();
  };
}

module.exports = { authorizeRoles };
