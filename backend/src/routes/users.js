const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { authenticate } = require('../middleware/auth');
const permissions = require('../services/permissionService');
const { targetDenied } = require('../controllers/accessControlController');
const { User } = require('../models');

// Administrators manage every user; a company administrator (Settings write
// right) those of their own company, and never gives the admin role away.
router.use(authenticate, async (req, res, next) => {
  try {
    if (req.user.role === 'admin') return next();
    const no = (message) => res.status(403).json({ success: false, message });
    const me = await permissions.forUser(req.user);
    if (me.superuser) return next();
    if (!permissions.can(me, 'app.settings', req.method === 'GET' ? 'read' : 'write')) return no('Access denied. Required roles: admin');
    if (req.method === 'GET') return next();
    const id = (req.path.match(/^\/([^/]+)/) || [])[1];
    if (id) {
      const user = await User.findByPk(id);
      const denied = user && await targetDenied(req, user);
      if (denied) return no(denied);
    }
    if (req.method === 'DELETE') return no('Only a super administrator can delete a user');
    if (req.body && req.body.role === 'admin') return no('Only a super administrator can give the admin role');
    if (req.body) {
      delete req.body.otherPermissions;
      if (req.method === 'POST' && !id) { req.body.companyId = req.user.companyId; } else delete req.body.companyId;
    }
    return next();
  } catch (e) { return next(e); }
});

router.get('/', userController.getAll);
router.get('/:id', userController.getById);
router.post('/', userController.create);
router.put('/:id', userController.update);
router.delete('/:id', userController.delete);
router.patch('/:id/status', userController.updateStatus);
router.post('/:id/reset-password', userController.resetPassword);

module.exports = router;
