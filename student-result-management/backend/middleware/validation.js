const { body, validationResult } = require('express-validator');

// Validation middleware to check for errors
const validateRequest = (req, res, next) => {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false,
            message: 'Validation errors',
            errors: errors.array().map(error => ({
                field: error.path,
                message: error.msg,
                value: error.value
            }))
        });
    }

    next();
};

// User validation rules
const validateUserRegistration = [
    body('firstName')
        .trim()
        .isLength({ min: 2, max: 50 })
        .withMessage('First name must be between 2 and 50 characters')
        .matches(/^[a-zA-Z\s]+$/)
        .withMessage('First name can only contain letters and spaces'),

    body('lastName')
        .trim()
        .isLength({ min: 2, max: 50 })
        .withMessage('Last name must be between 2 and 50 characters')
        .matches(/^[a-zA-Z\s]+$/)
        .withMessage('Last name can only contain letters and spaces'),

    body('email')
        .isEmail()
        .normalizeEmail()
        .withMessage('Please provide a valid email address'),

    body('password')
        .isLength({ min: 6 })
        .withMessage('Password must be at least 6 characters long')
        .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
        .withMessage('Password must contain at least one uppercase letter, one lowercase letter, and one number'),

    body('role')
        .isIn(['admin', 'teacher', 'student'])
        .withMessage('Role must be admin, teacher, or student'),

    body('phone')
        .optional()
        .isMobilePhone()
        .withMessage('Please provide a valid phone number'),

    validateRequest
];

const validateUserLogin = [
    body('email')
        .isEmail()
        .normalizeEmail()
        .withMessage('Please provide a valid email address'),

    body('password')
        .notEmpty()
        .withMessage('Password is required'),

    validateRequest
];

const validatePasswordChange = [
    body('currentPassword')
        .notEmpty()
        .withMessage('Current password is required'),

    body('newPassword')
        .isLength({ min: 6 })
        .withMessage('New password must be at least 6 characters long')
        .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
        .withMessage('New password must contain at least one uppercase letter, one lowercase letter, and one number'),

    validateRequest
];

// Course validation rules
const validateCourse = [
    body('name')
        .trim()
        .isLength({ min: 3, max: 100 })
        .withMessage('Course name must be between 3 and 100 characters'),

    body('code')
        .trim()
        .isLength({ min: 3, max: 20 })
        .withMessage('Course code must be between 3 and 20 characters')
        .matches(/^[A-Z0-9]+$/)
        .withMessage('Course code can only contain uppercase letters and numbers'),

    body('department')
        .trim()
        .isLength({ min: 2, max: 50 })
        .withMessage('Department must be between 2 and 50 characters'),

    body('duration.years')
        .isInt({ min: 1, max: 10 })
        .withMessage('Duration must be between 1 and 10 years'),

    body('duration.semesters')
        .isInt({ min: 1 })
        .withMessage('Number of semesters must be at least 1'),

    body('maxStudents')
        .optional()
        .isInt({ min: 1, max: 1000 })
        .withMessage('Maximum students must be between 1 and 1000'),

    validateRequest
];

// Subject validation rules
const validateSubject = [
    body('name')
        .trim()
        .isLength({ min: 3, max: 100 })
        .withMessage('Subject name must be between 3 and 100 characters'),

    body('code')
        .trim()
        .isLength({ min: 3, max: 20 })
        .withMessage('Subject code must be between 3 and 20 characters')
        .matches(/^[A-Z0-9]+$/)
        .withMessage('Subject code can only contain uppercase letters and numbers'),

    body('credits')
        .isInt({ min: 1, max: 10 })
        .withMessage('Credits must be between 1 and 10'),

    body('type')
        .isIn(['theory', 'practical', 'theory-practical'])
        .withMessage('Subject type must be theory, practical, or theory-practical'),

    body('department')
        .trim()
        .isLength({ min: 2, max: 50 })
        .withMessage('Department must be between 2 and 50 characters'),

    validateRequest
];

// Result validation rules
const validateResult = [
    body('student')
        .isMongoId()
        .withMessage('Valid student ID is required'),

    body('subject')
        .isMongoId()
        .withMessage('Valid subject ID is required'),

    body('course')
        .isMongoId()
        .withMessage('Valid course ID is required'),

    body('semester')
        .isInt({ min: 1, max: 12 })
        .withMessage('Semester must be between 1 and 12'),

    body('academicYear.startYear')
        .isInt({ min: 2000, max: 2100 })
        .withMessage('Academic start year must be between 2000 and 2100'),

    body('academicYear.endYear')
        .isInt({ min: 2000, max: 2100 })
        .withMessage('Academic end year must be between 2000 and 2100'),

    body('marks.theory.internal.obtained')
        .optional()
        .isFloat({ min: 0 })
        .withMessage('Theory internal marks must be a positive number'),

    body('marks.theory.external.obtained')
        .optional()
        .isFloat({ min: 0 })
        .withMessage('Theory external marks must be a positive number'),

    body('marks.practical.internal.obtained')
        .optional()
        .isFloat({ min: 0 })
        .withMessage('Practical internal marks must be a positive number'),

    body('marks.practical.external.obtained')
        .optional()
        .isFloat({ min: 0 })
        .withMessage('Practical external marks must be a positive number'),

    body('attendance.classesAttended')
        .optional()
        .isInt({ min: 0 })
        .withMessage('Classes attended must be a positive number'),

    body('attendance.totalClasses')
        .optional()
        .isInt({ min: 0 })
        .withMessage('Total classes must be a positive number'),

    validateRequest
];

// Student specific validation
const validateStudentInfo = [
    body('studentInfo.rollNumber')
        .optional()
        .trim()
        .isLength({ min: 3, max: 20 })
        .withMessage('Roll number must be between 3 and 20 characters'),

    body('studentInfo.dateOfBirth')
        .optional()
        .isISO8601()
        .withMessage('Please provide a valid date of birth'),

    body('studentInfo.admissionDate')
        .optional()
        .isISO8601()
        .withMessage('Please provide a valid admission date'),

    body('studentInfo.currentClass')
        .optional()
        .isMongoId()
        .withMessage('Valid course ID is required'),

    validateRequest
];

// Teacher specific validation
const validateTeacherInfo = [
    body('teacherInfo.employeeId')
        .optional()
        .trim()
        .isLength({ min: 3, max: 20 })
        .withMessage('Employee ID must be between 3 and 20 characters'),

    body('teacherInfo.joinDate')
        .optional()
        .isISO8601()
        .withMessage('Please provide a valid join date'),

    body('teacherInfo.experience')
        .optional()
        .isInt({ min: 0, max: 50 })
        .withMessage('Experience must be between 0 and 50 years'),

    body('teacherInfo.qualification')
        .optional()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage('Qualification must be between 2 and 100 characters'),

    validateRequest
];

// File upload validation
const validateFileUpload = (allowedTypes = []) => {
    return (req, res, next) => {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'No file uploaded'
            });
        }

        if (allowedTypes.length > 0 && !allowedTypes.includes(req.file.mimetype)) {
            return res.status(400).json({
                success: false,
                message: `Invalid file type. Allowed types: ${allowedTypes.join(', ')}`
            });
        }

        const maxSize = parseInt(process.env.MAX_FILE_SIZE) || 5 * 1024 * 1024; // 5MB default
        if (req.file.size > maxSize) {
            return res.status(400).json({
                success: false,
                message: `File too large. Maximum size: ${maxSize / (1024 * 1024)}MB`
            });
        }

        next();
    };
};

module.exports = {
    validateRequest,
    validateUserRegistration,
    validateUserLogin,
    validatePasswordChange,
    validateCourse,
    validateSubject,
    validateResult,
    validateStudentInfo,
    validateTeacherInfo,
    validateFileUpload
};
