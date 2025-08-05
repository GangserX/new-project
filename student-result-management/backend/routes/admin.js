const express = require('express');
const User = require('../models/User');
const Course = require('../models/Course');
const Subject = require('../models/Subject');
const Result = require('../models/Result');
const { authenticate, authorize } = require('../middleware/auth');
const { validateUserRegistration, validateCourse, validateSubject } = require('../middleware/validation');
const XLSX = require('xlsx');
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

const router = express.Router();

// Apply authentication and admin authorization to all routes
router.use(authenticate);
router.use(authorize('admin'));

// ============= USER MANAGEMENT =============

// @route   GET /api/admin/users
// @desc    Get all users with filtering and pagination
// @access  Private (Admin)
router.get('/users', async (req, res) => {
    try {
        const {
            role,
            isActive,
            search,
            page = 1,
            limit = 10,
            sortBy = 'createdAt',
            sortOrder = 'desc'
        } = req.query;

        // Build query
        const query = {};
        if (role) query.role = role;
        if (isActive !== undefined) query.isActive = isActive === 'true';

        if (search) {
            query.$or = [
                { firstName: { $regex: search, $options: 'i' } },
                { lastName: { $regex: search, $options: 'i' } },
                { email: { $regex: search, $options: 'i' } },
                { 'studentInfo.rollNumber': { $regex: search, $options: 'i' } },
                { 'teacherInfo.employeeId': { $regex: search, $options: 'i' } }
            ];
        }

        // Execute query with pagination
        const skip = (parseInt(page) - 1) * parseInt(limit);
        const sortObject = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };

        const users = await User.find(query)
            .populate('studentInfo.currentClass', 'name code')
            .populate('teacherInfo.assignedSubjects', 'name code')
            .populate('teacherInfo.assignedClasses', 'name code')
            .sort(sortObject)
            .skip(skip)
            .limit(parseInt(limit));

        const total = await User.countDocuments(query);

        res.status(200).json({
            success: true,
            data: {
                users,
                pagination: {
                    currentPage: parseInt(page),
                    totalPages: Math.ceil(total / parseInt(limit)),
                    totalUsers: total,
                    hasNextPage: skip + users.length < total,
                    hasPrevPage: parseInt(page) > 1
                }
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching users',
            error: error.message
        });
    }
});

// @route   POST /api/admin/users
// @desc    Create new user
// @access  Private (Admin)
router.post('/users', validateUserRegistration, async (req, res) => {
    try {
        const userData = req.body;

        // Check if user already exists
        const existingUser = await User.findOne({ email: userData.email });
        if (existingUser) {
            return res.status(400).json({
                success: false,
                message: 'User already exists with this email'
            });
        }

        const user = await User.create(userData);

        // Populate related fields
        await user.populate('studentInfo.currentClass teacherInfo.assignedSubjects teacherInfo.assignedClasses');

        res.status(201).json({
            success: true,
            message: 'User created successfully',
            data: { user }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error creating user',
            error: error.message
        });
    }
});

// @route   GET /api/admin/users/:id
// @desc    Get user by ID
// @access  Private (Admin)
router.get('/users/:id', async (req, res) => {
    try {
        const user = await User.findById(req.params.id)
            .populate('studentInfo.currentClass')
            .populate('teacherInfo.assignedSubjects')
            .populate('teacherInfo.assignedClasses');

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        res.status(200).json({
            success: true,
            data: { user }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching user',
            error: error.message
        });
    }
});

// @route   PUT /api/admin/users/:id
// @desc    Update user
// @access  Private (Admin)
router.put('/users/:id', async (req, res) => {
    try {
        const user = await User.findByIdAndUpdate(
            req.params.id,
            req.body,
            { new: true, runValidators: true }
        ).populate('studentInfo.currentClass teacherInfo.assignedSubjects teacherInfo.assignedClasses');

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        res.status(200).json({
            success: true,
            message: 'User updated successfully',
            data: { user }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error updating user',
            error: error.message
        });
    }
});

// @route   DELETE /api/admin/users/:id
// @desc    Delete/deactivate user
// @access  Private (Admin)
router.delete('/users/:id', async (req, res) => {
    try {
        const { permanent } = req.query;

        if (permanent === 'true') {
            // Permanent deletion (use with caution)
            await User.findByIdAndDelete(req.params.id);
            res.status(200).json({
                success: true,
                message: 'User permanently deleted'
            });
        } else {
            // Soft delete (deactivate)
            const user = await User.findByIdAndUpdate(
                req.params.id,
                { isActive: false },
                { new: true }
            );

            if (!user) {
                return res.status(404).json({
                    success: false,
                    message: 'User not found'
                });
            }

            res.status(200).json({
                success: true,
                message: 'User deactivated successfully',
                data: { user }
            });
        }
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error deleting user',
            error: error.message
        });
    }
});

// ============= COURSE MANAGEMENT =============

// @route   GET /api/admin/courses
// @desc    Get all courses
// @access  Private (Admin)
router.get('/courses', async (req, res) => {
    try {
        const courses = await Course.find()
            .populate('subjects.subject', 'name code credits')
            .populate('coordinatorId', 'firstName lastName email')
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            data: { courses }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching courses',
            error: error.message
        });
    }
});

// @route   POST /api/admin/courses
// @desc    Create new course
// @access  Private (Admin)
router.post('/courses', validateCourse, async (req, res) => {
    try {
        const course = await Course.create(req.body);

        await course.populate('coordinatorId', 'firstName lastName email');

        res.status(201).json({
            success: true,
            message: 'Course created successfully',
            data: { course }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error creating course',
            error: error.message
        });
    }
});

// @route   PUT /api/admin/courses/:id
// @desc    Update course
// @access  Private (Admin)
router.put('/courses/:id', async (req, res) => {
    try {
        const course = await Course.findByIdAndUpdate(
            req.params.id,
            req.body,
            { new: true, runValidators: true }
        ).populate('subjects.subject coordinatorId');

        if (!course) {
            return res.status(404).json({
                success: false,
                message: 'Course not found'
            });
        }

        res.status(200).json({
            success: true,
            message: 'Course updated successfully',
            data: { course }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error updating course',
            error: error.message
        });
    }
});

// ============= SUBJECT MANAGEMENT =============

// @route   GET /api/admin/subjects
// @desc    Get all subjects
// @access  Private (Admin)
router.get('/subjects', async (req, res) => {
    try {
        const subjects = await Subject.find()
            .populate('faculty.teacher', 'firstName lastName email')
            .populate('createdBy', 'firstName lastName email')
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            data: { subjects }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching subjects',
            error: error.message
        });
    }
});

// @route   POST /api/admin/subjects
// @desc    Create new subject
// @access  Private (Admin)
router.post('/subjects', validateSubject, async (req, res) => {
    try {
        const subjectData = { ...req.body, createdBy: req.user.id };
        const subject = await Subject.create(subjectData);

        await subject.populate('faculty.teacher createdBy');

        res.status(201).json({
            success: true,
            message: 'Subject created successfully',
            data: { subject }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error creating subject',
            error: error.message
        });
    }
});

// ============= TEACHER-SUBJECT/COURSE ASSIGNMENT =============

// @route   PUT /api/admin/teachers/:teacherId/assign-subjects
// @desc    Assign subjects to teacher
// @access  Private (Admin)
router.put('/teachers/:teacherId/assign-subjects', async (req, res) => {
    try {
        const { subjectIds } = req.body;

        const teacher = await User.findById(req.params.teacherId);
        if (!teacher || teacher.role !== 'teacher') {
            return res.status(404).json({
                success: false,
                message: 'Teacher not found'
            });
        }

        // Update teacher's assigned subjects
        teacher.teacherInfo.assignedSubjects = subjectIds;
        await teacher.save();

        // Update subjects to include this teacher
        await Subject.updateMany(
            { _id: { $in: subjectIds } },
            { $addToSet: { 'faculty': { teacher: teacher._id, role: 'lecturer' } } }
        );

        await teacher.populate('teacherInfo.assignedSubjects teacherInfo.assignedClasses');

        res.status(200).json({
            success: true,
            message: 'Subjects assigned successfully',
            data: { teacher }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error assigning subjects',
            error: error.message
        });
    }
});

// @route   PUT /api/admin/teachers/:teacherId/assign-courses
// @desc    Assign courses/classes to teacher
// @access  Private (Admin)
router.put('/teachers/:teacherId/assign-courses', async (req, res) => {
    try {
        const { courseIds } = req.body;

        const teacher = await User.findById(req.params.teacherId);
        if (!teacher || teacher.role !== 'teacher') {
            return res.status(404).json({
                success: false,
                message: 'Teacher not found'
            });
        }

        teacher.teacherInfo.assignedClasses = courseIds;
        await teacher.save();

        await teacher.populate('teacherInfo.assignedSubjects teacherInfo.assignedClasses');

        res.status(200).json({
            success: true,
            message: 'Courses assigned successfully',
            data: { teacher }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error assigning courses',
            error: error.message
        });
    }
});

// ============= ANALYTICS =============

// @route   GET /api/admin/analytics/overview
// @desc    Get system overview analytics
// @access  Private (Admin)
router.get('/analytics/overview', async (req, res) => {
    try {
        const [
            totalStudents,
            totalTeachers,
            totalCourses,
            totalSubjects,
            activeStudents,
            recentResults
        ] = await Promise.all([
            User.countDocuments({ role: 'student' }),
            User.countDocuments({ role: 'teacher' }),
            Course.countDocuments(),
            Subject.countDocuments(),
            User.countDocuments({ role: 'student', isActive: true }),
            Result.find().sort({ createdAt: -1 }).limit(10).populate('student subject', 'firstName lastName name')
        ]);

        res.status(200).json({
            success: true,
            data: {
                overview: {
                    totalStudents,
                    totalTeachers,
                    totalCourses,
                    totalSubjects,
                    activeStudents
                },
                recentResults
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching analytics',
            error: error.message
        });
    }
});

// @route   GET /api/admin/analytics/performance
// @desc    Get performance analytics
// @access  Private (Admin)
router.get('/analytics/performance', async (req, res) => {
    try {
        const { academicYear, semester } = req.query;

        const matchQuery = {};
        if (academicYear) matchQuery['academicYear.startYear'] = parseInt(academicYear);
        if (semester) matchQuery.semester = parseInt(semester);

        const performanceData = await Result.aggregate([
            { $match: matchQuery },
            {
                $group: {
                    _id: '$subject',
                    averagePercentage: { $avg: '$percentage' },
                    totalStudents: { $sum: 1 },
                    passedStudents: {
                        $sum: { $cond: [{ $gte: ['$percentage', 40] }, 1, 0] }
                    }
                }
            },
            {
                $lookup: {
                    from: 'subjects',
                    localField: '_id',
                    foreignField: '_id',
                    as: 'subject'
                }
            },
            { $unwind: '$subject' },
            {
                $addFields: {
                    passPercentage: {
                        $multiply: [{ $divide: ['$passedStudents', '$totalStudents'] }, 100]
                    }
                }
            },
            { $sort: { averagePercentage: -1 } }
        ]);

        res.status(200).json({
            success: true,
            data: { performanceData }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching performance analytics',
            error: error.message
        });
    }
});

// ============= BULK OPERATIONS =============

// @route   POST /api/admin/export/results
// @desc    Export results to Excel
// @access  Private (Admin)
router.post('/export/results', async (req, res) => {
    try {
        const { course, subject, semester, academicYear, format = 'excel' } = req.body;

        const query = {};
        if (course) query.course = course;
        if (subject) query.subject = subject;
        if (semester) query.semester = semester;
        if (academicYear) query['academicYear.startYear'] = academicYear;

        const results = await Result.find(query)
            .populate('student', 'firstName lastName email studentInfo.rollNumber')
            .populate('subject', 'name code')
            .populate('course', 'name code')
            .sort({ 'student.lastName': 1 });

        if (format === 'excel') {
            // Create Excel workbook
            const workbook = XLSX.utils.book_new();
            const worksheetData = [
                ['Roll Number', 'Student Name', 'Email', 'Subject', 'Course', 'Semester', 'Academic Year', 'Total Marks', 'Percentage', 'Grade', 'Status']
            ];

            results.forEach(result => {
                worksheetData.push([
                    result.student.studentInfo?.rollNumber || 'N/A',
                    result.student.fullName,
                    result.student.email,
                    result.subject.name,
                    result.course.name,
                    result.semester,
                    `${result.academicYear.startYear}-${result.academicYear.endYear}`,
                    `${result.totalMarks.obtained}/${result.totalMarks.total}`,
                    result.percentage,
                    result.grade.letter,
                    result.status
                ]);
            });

            const worksheet = XLSX.utils.aoa_to_sheet(worksheetData);
            XLSX.utils.book_append_sheet(workbook, worksheet, 'Results');

            const fileName = `results_export_${Date.now()}.xlsx`;
            const filePath = path.join('uploads', fileName);

            XLSX.writeFile(workbook, filePath);

            res.status(200).json({
                success: true,
                message: 'Results exported successfully',
                data: {
                    downloadUrl: `/uploads/${fileName}`,
                    fileName
                }
            });
        } else {
            res.status(400).json({
                success: false,
                message: 'Unsupported export format'
            });
        }
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error exporting results',
            error: error.message
        });
    }
});

module.exports = router;
