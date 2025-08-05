const express = require('express');
const Subject = require('../models/Subject');
const User = require('../models/User');
const Course = require('../models/Course');
const { authenticate, authorize } = require('../middleware/auth');
const { validateSubject } = require('../middleware/validation');

const router = express.Router();

router.use(authenticate);

// @route   GET /api/subjects
// @desc    Get all subjects
// @access  Private
router.get('/', async (req, res) => {
    try {
        const {
            department,
            type,
            isActive,
            search,
            page = 1,
            limit = 10,
            sortBy = 'name',
            sortOrder = 'asc'
        } = req.query;

        // Build query
        const query = {};
        if (department) query.department = department;
        if (type) query.type = type;
        if (isActive !== undefined) query.isActive = isActive === 'true';

        if (search) {
            query.$or = [
                { name: { $regex: search, $options: 'i' } },
                { code: { $regex: search, $options: 'i' } },
                { department: { $regex: search, $options: 'i' } }
            ];
        }

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const sortObject = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };

        const subjects = await Subject.find(query)
            .populate('faculty.teacher', 'firstName lastName email')
            .populate('createdBy', 'firstName lastName')
            .sort(sortObject)
            .skip(skip)
            .limit(parseInt(limit));

        const total = await Subject.countDocuments(query);

        res.status(200).json({
            success: true,
            data: {
                subjects,
                pagination: {
                    currentPage: parseInt(page),
                    totalPages: Math.ceil(total / parseInt(limit)),
                    totalSubjects: total,
                    hasNextPage: skip + subjects.length < total,
                    hasPrevPage: parseInt(page) > 1
                }
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching subjects',
            error: error.message
        });
    }
});

// @route   GET /api/subjects/:id
// @desc    Get single subject
// @access  Private
router.get('/:id', async (req, res) => {
    try {
        const subject = await Subject.findById(req.params.id)
            .populate('faculty.teacher', 'firstName lastName email phone teacherInfo.qualification')
            .populate('createdBy', 'firstName lastName email');

        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        // Get courses that include this subject
        const courses = await Course.find({
            'subjects.subject': subject._id
        }).select('name code department');

        res.status(200).json({
            success: true,
            data: {
                subject,
                courses
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching subject',
            error: error.message
        });
    }
});

// @route   POST /api/subjects
// @desc    Create new subject
// @access  Private (Admin/Teacher)
router.post('/', authorize('admin', 'teacher'), validateSubject, async (req, res) => {
    try {
        // Check if subject code already exists
        const existingSubject = await Subject.findOne({ code: req.body.code.toUpperCase() });
        if (existingSubject) {
            return res.status(400).json({
                success: false,
                message: 'Subject with this code already exists'
            });
        }

        const subjectData = {
            ...req.body,
            code: req.body.code.toUpperCase(),
            createdBy: req.user.id
        };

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

// @route   PUT /api/subjects/:id
// @desc    Update subject
// @access  Private (Admin)
router.put('/:id', authorize('admin'), async (req, res) => {
    try {
        const subject = await Subject.findById(req.params.id);

        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        // If code is being updated, check for duplicates
        if (req.body.code && req.body.code.toUpperCase() !== subject.code) {
            const existingSubject = await Subject.findOne({
                code: req.body.code.toUpperCase(),
                _id: { $ne: req.params.id }
            });

            if (existingSubject) {
                return res.status(400).json({
                    success: false,
                    message: 'Subject with this code already exists'
                });
            }
        }

        const updateData = {
            ...req.body,
            ...(req.body.code && { code: req.body.code.toUpperCase() })
        };

        const updatedSubject = await Subject.findByIdAndUpdate(
            req.params.id,
            updateData,
            { new: true, runValidators: true }
        ).populate('faculty.teacher createdBy');

        res.status(200).json({
            success: true,
            message: 'Subject updated successfully',
            data: { subject: updatedSubject }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error updating subject',
            error: error.message
        });
    }
});

// @route   DELETE /api/subjects/:id
// @desc    Delete/deactivate subject
// @access  Private (Admin)
router.delete('/:id', authorize('admin'), async (req, res) => {
    try {
        const { permanent } = req.query;
        const subject = await Subject.findById(req.params.id);

        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        // Check if subject is used in any courses
        const coursesUsingSubject = await Course.countDocuments({
            'subjects.subject': subject._id
        });

        if (coursesUsingSubject > 0 && permanent === 'true') {
            return res.status(400).json({
                success: false,
                message: 'Cannot permanently delete subject that is used in courses'
            });
        }

        if (permanent === 'true') {
            await Subject.findByIdAndDelete(req.params.id);
            res.status(200).json({
                success: true,
                message: 'Subject permanently deleted'
            });
        } else {
            // Soft delete (deactivate)
            subject.isActive = false;
            await subject.save();

            res.status(200).json({
                success: true,
                message: 'Subject deactivated successfully',
                data: { subject }
            });
        }
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error deleting subject',
            error: error.message
        });
    }
});

// @route   POST /api/subjects/:id/faculty
// @desc    Add teacher to subject faculty
// @access  Private (Admin)
router.post('/:id/faculty', authorize('admin'), async (req, res) => {
    try {
        const { teacherId, role = 'lecturer' } = req.body;

        const subject = await Subject.findById(req.params.id);
        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        const teacher = await User.findById(teacherId);
        if (!teacher || teacher.role !== 'teacher') {
            return res.status(400).json({
                success: false,
                message: 'Teacher not found'
            });
        }

        // Check if teacher is already added to this subject
        const existingFaculty = subject.faculty.find(f => f.teacher.toString() === teacherId);
        if (existingFaculty) {
            return res.status(400).json({
                success: false,
                message: 'Teacher is already assigned to this subject'
            });
        }

        // Add teacher to subject faculty
        subject.faculty.push({ teacher: teacherId, role });
        await subject.save();

        // Add subject to teacher's assigned subjects
        if (!teacher.teacherInfo.assignedSubjects.includes(subject._id)) {
            teacher.teacherInfo.assignedSubjects.push(subject._id);
            await teacher.save();
        }

        await subject.populate('faculty.teacher', 'firstName lastName email');

        res.status(200).json({
            success: true,
            message: 'Teacher added to subject faculty successfully',
            data: { subject }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error adding teacher to subject',
            error: error.message
        });
    }
});

// @route   DELETE /api/subjects/:id/faculty/:teacherId
// @desc    Remove teacher from subject faculty
// @access  Private (Admin)
router.delete('/:id/faculty/:teacherId', authorize('admin'), async (req, res) => {
    try {
        const subject = await Subject.findById(req.params.id);
        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        // Remove teacher from subject faculty
        subject.faculty = subject.faculty.filter(f => f.teacher.toString() !== req.params.teacherId);
        await subject.save();

        // Remove subject from teacher's assigned subjects
        const teacher = await User.findById(req.params.teacherId);
        if (teacher) {
            teacher.teacherInfo.assignedSubjects = teacher.teacherInfo.assignedSubjects.filter(
                subjectId => !subjectId.equals(subject._id)
            );
            await teacher.save();
        }

        await subject.populate('faculty.teacher', 'firstName lastName email');

        res.status(200).json({
            success: true,
            message: 'Teacher removed from subject faculty successfully',
            data: { subject }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error removing teacher from subject',
            error: error.message
        });
    }
});

// @route   GET /api/subjects/:id/teachers
// @desc    Get all teachers assigned to a subject
// @access  Private
router.get('/:id/teachers', async (req, res) => {
    try {
        const subject = await Subject.findById(req.params.id)
            .populate({
                path: 'faculty.teacher',
                select: 'firstName lastName email phone teacherInfo',
                populate: {
                    path: 'teacherInfo.assignedClasses',
                    select: 'name code'
                }
            });

        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        const teachers = subject.faculty.map(f => ({
            teacher: f.teacher,
            role: f.role,
            _id: f._id
        }));

        res.status(200).json({
            success: true,
            data: {
                subject: {
                    _id: subject._id,
                    name: subject.name,
                    code: subject.code
                },
                teachers
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching subject teachers',
            error: error.message
        });
    }
});

// @route   GET /api/subjects/teacher/:teacherId
// @desc    Get subjects assigned to a teacher
// @access  Private
router.get('/teacher/:teacherId', async (req, res) => {
    try {
        // Check access permissions
        if (req.user.role === 'teacher' && req.user.id !== req.params.teacherId) {
            return res.status(403).json({
                success: false,
                message: 'Access denied'
            });
        }

        const teacher = await User.findById(req.params.teacherId)
            .populate('teacherInfo.assignedSubjects', 'name code credits type department');

        if (!teacher || teacher.role !== 'teacher') {
            return res.status(404).json({
                success: false,
                message: 'Teacher not found'
            });
        }

        res.status(200).json({
            success: true,
            data: {
                teacher: {
                    _id: teacher._id,
                    name: teacher.fullName,
                    email: teacher.email
                },
                subjects: teacher.teacherInfo.assignedSubjects
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching teacher subjects',
            error: error.message
        });
    }
});

// @route   GET /api/subjects/meta/departments
// @desc    Get list of all departments
// @access  Private
router.get('/meta/departments', async (req, res) => {
    try {
        const departments = await Subject.distinct('department');

        res.status(200).json({
            success: true,
            data: { departments: departments.sort() }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching departments',
            error: error.message
        });
    }
});

// @route   GET /api/subjects/meta/types
// @desc    Get list of all subject types
// @access  Private
router.get('/meta/types', async (req, res) => {
    try {
        const types = ['theory', 'practical', 'theory-practical'];

        res.status(200).json({
            success: true,
            data: { types }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching subject types',
            error: error.message
        });
    }
});

// @route   PUT /api/subjects/:id/grading
// @desc    Update subject grading scheme
// @access  Private (Admin)
router.put('/:id/grading', authorize('admin'), async (req, res) => {
    try {
        const { grading } = req.body;

        const subject = await Subject.findById(req.params.id);
        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        subject.grading = { ...subject.grading, ...grading };
        await subject.save();

        res.status(200).json({
            success: true,
            message: 'Subject grading scheme updated successfully',
            data: { subject }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error updating grading scheme',
            error: error.message
        });
    }
});

// @route   PUT /api/subjects/:id/assessment
// @desc    Update subject assessment structure
// @access  Private (Admin)
router.put('/:id/assessment', authorize('admin'), async (req, res) => {
    try {
        const { assessment } = req.body;

        const subject = await Subject.findById(req.params.id);
        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        subject.assessment = { ...subject.assessment, ...assessment };
        await subject.save();

        res.status(200).json({
            success: true,
            message: 'Subject assessment structure updated successfully',
            data: { subject }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error updating assessment structure',
            error: error.message
        });
    }
});

// @route   GET /api/subjects/:id/statistics
// @desc    Get subject statistics
// @access  Private (Teacher/Admin)
router.get('/:id/statistics', authorize('teacher', 'admin'), async (req, res) => {
    try {
        const subject = await Subject.findById(req.params.id);
        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        // Check if teacher is assigned to this subject
        if (req.user.role === 'teacher') {
            const teacher = await User.findById(req.user.id);
            if (!teacher.teacherInfo.assignedSubjects.includes(subject._id)) {
                return res.status(403).json({
                    success: false,
                    message: 'Access denied'
                });
            }
        }

        // Get subject statistics from Results collection
        const Result = require('../models/Result');

        const stats = await Result.aggregate([
            { $match: { subject: subject._id } },
            {
                $group: {
                    _id: null,
                    totalStudents: { $sum: 1 },
                    averagePercentage: { $avg: '$percentage' },
                    highestPercentage: { $max: '$percentage' },
                    lowestPercentage: { $min: '$percentage' },
                    passedStudents: {
                        $sum: { $cond: [{ $gte: ['$percentage', 40] }, 1, 0] }
                    }
                }
            }
        ]);

        const statistics = stats[0] || {
            totalStudents: 0,
            averagePercentage: 0,
            highestPercentage: 0,
            lowestPercentage: 0,
            passedStudents: 0
        };

        statistics.passPercentage = statistics.totalStudents > 0 ?
            (statistics.passedStudents / statistics.totalStudents) * 100 : 0;

        // Get courses using this subject
        const coursesCount = await Course.countDocuments({
            'subjects.subject': subject._id
        });

        res.status(200).json({
            success: true,
            data: {
                subject: {
                    _id: subject._id,
                    name: subject.name,
                    code: subject.code
                },
                statistics,
                coursesUsingSubject: coursesCount
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching subject statistics',
            error: error.message
        });
    }
});

module.exports = router;
