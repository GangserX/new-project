const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Middleware to authenticate JWT token
const authenticate = async (req, res, next) => {
    try {
        let token;

        // Check if token exists in headers
        if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
            token = req.headers.authorization.split(' ')[1];
        }

        if (!token) {
            return res.status(401).json({
                success: false,
                message: 'Access denied. No token provided.'
            });
        }

        // Verify token
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // Find user and add to request
        const user = await User.findById(decoded.id).select('-password');

        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Token is invalid. User not found.'
            });
        }

        if (!user.isActive) {
            return res.status(401).json({
                success: false,
                message: 'Account is deactivated. Please contact administrator.'
            });
        }

        req.user = user;
        next();
    } catch (error) {
        if (error.name === 'JsonWebTokenError') {
            return res.status(401).json({
                success: false,
                message: 'Invalid token.'
            });
        } else if (error.name === 'TokenExpiredError') {
            return res.status(401).json({
                success: false,
                message: 'Token expired.'
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Server error during authentication.'
        });
    }
};

// Middleware to authorize based on roles
const authorize = (...roles) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: 'Please authenticate first.'
            });
        }

        if (!roles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: `Access denied. Required role: ${roles.join(' or ')}`
            });
        }

        next();
    };
};

// Middleware to check if user owns the resource or is admin
const checkOwnership = (resourceUserField = 'user') => {
    return (req, res, next) => {
        // Admin can access any resource
        if (req.user.role === 'admin') {
            return next();
        }

        // Check if user owns the resource
        if (req.body[resourceUserField] && req.body[resourceUserField].toString() !== req.user.id) {
            return res.status(403).json({
                success: false,
                message: 'Access denied. You can only access your own resources.'
            });
        }

        // For students, ensure they can only access their own data
        if (req.user.role === 'student') {
            req.body.student = req.user.id;
            req.query.student = req.user.id;
        }

        next();
    };
};

// Middleware to check if teacher is assigned to subject/course
const checkTeacherAssignment = async (req, res, next) => {
    try {
        if (req.user.role === 'admin') {
            return next();
        }

        if (req.user.role !== 'teacher') {
            return res.status(403).json({
                success: false,
                message: 'Access denied. Teacher role required.'
            });
        }

        const teacher = await User.findById(req.user.id).populate('teacherInfo.assignedSubjects teacherInfo.assignedClasses');

        // Check subject assignment if subjectId is provided
        if (req.body.subject || req.params.subjectId || req.query.subject) {
            const subjectId = req.body.subject || req.params.subjectId || req.query.subject;
            const isAssignedToSubject = teacher.teacherInfo.assignedSubjects.some(
                subject => subject._id.toString() === subjectId.toString()
            );

            if (!isAssignedToSubject) {
                return res.status(403).json({
                    success: false,
                    message: 'Access denied. You are not assigned to this subject.'
                });
            }
        }

        // Check course assignment if courseId is provided
        if (req.body.course || req.params.courseId || req.query.course) {
            const courseId = req.body.course || req.params.courseId || req.query.course;
            const isAssignedToCourse = teacher.teacherInfo.assignedClasses.some(
                course => course._id.toString() === courseId.toString()
            );

            if (!isAssignedToCourse) {
                return res.status(403).json({
                    success: false,
                    message: 'Access denied. You are not assigned to this course.'
                });
            }
        }

        next();
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Server error during authorization check.'
        });
    }
};

// Optional authentication (for public routes that can benefit from user context)
const optionalAuth = async (req, res, next) => {
    try {
        let token;

        if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
            token = req.headers.authorization.split(' ')[1];
        }

        if (token) {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const user = await User.findById(decoded.id).select('-password');

            if (user && user.isActive) {
                req.user = user;
            }
        }

        next();
    } catch (error) {
        // Continue without authentication
        next();
    }
};

module.exports = {
    authenticate,
    authorize,
    checkOwnership,
    checkTeacherAssignment,
    optionalAuth
};
