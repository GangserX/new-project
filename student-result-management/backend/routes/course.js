const express = require('express');
const Course = require('../models/Course');
const User = require('../models/User');
const Subject = require('../models/Subject');
const { authenticate, authorize } = require('../middleware/auth');
const { validateCourse } = require('../middleware/validation');

const router = express.Router();

router.use(authenticate);

// @route   GET /api/courses
// @desc    Get all courses
// @access  Private
router.get('/', async (req, res) => {
    try {
        const {
            department,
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

        const courses = await Course.find(query)
            .populate('coordinatorId', 'firstName lastName email')
            .populate('subjects.subject', 'name code credits')
            .sort(sortObject)
            .skip(skip)
            .limit(parseInt(limit));

        const total = await Course.countDocuments(query);

        res.status(200).json({
            success: true,
            data: {
                courses,
                pagination: {
                    currentPage: parseInt(page),
                    totalPages: Math.ceil(total / parseInt(limit)),
                    totalCourses: total,
                    hasNextPage: skip + courses.length < total,
                    hasPrevPage: parseInt(page) > 1
                }
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching courses',
            error: error.message
        });
    }
});

// @route   GET /api/courses/:id
// @desc    Get single course
// @access  Private
router.get('/:id', async (req, res) => {
    try {
        const course = await Course.findById(req.params.id)
            .populate('coordinatorId', 'firstName lastName email phone')
            .populate({
                path: 'subjects.subject',
                select: 'name code credits type description',
                populate: {
                    path: 'faculty.teacher',
                    select: 'firstName lastName email'
                }
            });

        if (!course) {
            return res.status(404).json({
                success: false,
                message: 'Course not found'
            });
        }

        // Get enrolled students count
        const enrolledStudents = await User.countDocuments({
            role: 'student',
            'studentInfo.currentClass': course._id,
            isActive: true
        });

        res.status(200).json({
            success: true,
            data: {
                course: {
                    ...course.toObject(),
                    currentEnrollment: enrolledStudents
                }
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching course',
            error: error.message
        });
    }
});

// @route   POST /api/courses
// @desc    Create new course
// @access  Private (Admin)
router.post('/', authorize('admin'), validateCourse, async (req, res) => {
    try {
        // Check if course code already exists
        const existingCourse = await Course.findOne({ code: req.body.code.toUpperCase() });
        if (existingCourse) {
            return res.status(400).json({
                success: false,
                message: 'Course with this code already exists'
            });
        }

        const courseData = {
            ...req.body,
            code: req.body.code.toUpperCase()
        };

        const course = await Course.create(courseData);
        await course.populate('coordinatorId subjects.subject');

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

// @route   PUT /api/courses/:id
// @desc    Update course
// @access  Private (Admin)
router.put('/:id', authorize('admin'), async (req, res) => {
    try {
        const course = await Course.findById(req.params.id);

        if (!course) {
            return res.status(404).json({
                success: false,
                message: 'Course not found'
            });
        }

        // If code is being updated, check for duplicates
        if (req.body.code && req.body.code.toUpperCase() !== course.code) {
            const existingCourse = await Course.findOne({
                code: req.body.code.toUpperCase(),
                _id: { $ne: req.params.id }
            });

            if (existingCourse) {
                return res.status(400).json({
                    success: false,
                    message: 'Course with this code already exists'
                });
            }
        }

        const updateData = {
            ...req.body,
            ...(req.body.code && { code: req.body.code.toUpperCase() })
        };

        const updatedCourse = await Course.findByIdAndUpdate(
            req.params.id,
            updateData,
            { new: true, runValidators: true }
        ).populate('coordinatorId subjects.subject');

        res.status(200).json({
            success: true,
            message: 'Course updated successfully',
            data: { course: updatedCourse }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error updating course',
            error: error.message
        });
    }
});

// @route   DELETE /api/courses/:id
// @desc    Delete/deactivate course
// @access  Private (Admin)
router.delete('/:id', authorize('admin'), async (req, res) => {
    try {
        const { permanent } = req.query;
        const course = await Course.findById(req.params.id);

        if (!course) {
            return res.status(404).json({
                success: false,
                message: 'Course not found'
            });
        }

        // Check if course has enrolled students
        const enrolledStudents = await User.countDocuments({
            role: 'student',
            'studentInfo.currentClass': course._id,
            isActive: true
        });

        if (enrolledStudents > 0 && permanent === 'true') {
            return res.status(400).json({
                success: false,
                message: 'Cannot permanently delete course with enrolled students'
            });
        }

        if (permanent === 'true') {
            await Course.findByIdAndDelete(req.params.id);
            res.status(200).json({
                success: true,
                message: 'Course permanently deleted'
            });
        } else {
            // Soft delete (deactivate)
            course.isActive = false;
            await course.save();

            res.status(200).json({
                success: true,
                message: 'Course deactivated successfully',
                data: { course }
            });
        }
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error deleting course',
            error: error.message
        });
    }
});

// @route   POST /api/courses/:id/subjects
// @desc    Add subject to course
// @access  Private (Admin)
router.post('/:id/subjects', authorize('admin'), async (req, res) => {
    try {
        const { subjectId, semester, isCore = true } = req.body;

        const course = await Course.findById(req.params.id);
        if (!course) {
            return res.status(404).json({
                success: false,
                message: 'Course not found'
            });
        }

        const subject = await Subject.findById(subjectId);
        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        // Check if subject is already added to this course
        const existingSubject = course.subjects.find(s =>
            s.subject.toString() === subjectId && s.semester === parseInt(semester)
        );

        if (existingSubject) {
            return res.status(400).json({
                success: false,
                message: 'Subject already exists in this course for the specified semester'
            });
        }

        course.subjects.push({
            subject: subjectId,
            semester: parseInt(semester),
            isCore
        });

        // Update total credits
        course.totalCredits = course.subjects.reduce((total, s) => {
            return total + (subject.credits || 0);
        }, 0);

        await course.save();
        await course.populate('subjects.subject');

        res.status(200).json({
            success: true,
            message: 'Subject added to course successfully',
            data: { course }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error adding subject to course',
            error: error.message
        });
    }
});

// @route   DELETE /api/courses/:id/subjects/:subjectId
// @desc    Remove subject from course
// @access  Private (Admin)
router.delete('/:id/subjects/:subjectId', authorize('admin'), async (req, res) => {
    try {
        const { semester } = req.query;

        const course = await Course.findById(req.params.id);
        if (!course) {
            return res.status(404).json({
                success: false,
                message: 'Course not found'
            });
        }

        // Remove subject from course
        course.subjects = course.subjects.filter(s => {
            if (semester) {
                return !(s.subject.toString() === req.params.subjectId && s.semester === parseInt(semester));
            }
            return s.subject.toString() !== req.params.subjectId;
        });

        // Recalculate total credits
        const subjects = await Subject.find({
            _id: { $in: course.subjects.map(s => s.subject) }
        });

        course.totalCredits = subjects.reduce((total, subject) => {
            return total + (subject.credits || 0);
        }, 0);

        await course.save();
        await course.populate('subjects.subject');

        res.status(200).json({
            success: true,
            message: 'Subject removed from course successfully',
            data: { course }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error removing subject from course',
            error: error.message
        });
    }
});

// @route   GET /api/courses/:id/students
// @desc    Get students enrolled in a course
// @access  Private
router.get('/:id/students', async (req, res) => {
    try {
        const {
            search,
            isActive = 'true',
            page = 1,
            limit = 20,
            sortBy = 'studentInfo.rollNumber',
            sortOrder = 'asc'
        } = req.query;

        // Check if course exists
        const course = await Course.findById(req.params.id);
        if (!course) {
            return res.status(404).json({
                success: false,
                message: 'Course not found'
            });
        }

        // Build query
        const query = {
            role: 'student',
            'studentInfo.currentClass': req.params.id
        };

        if (isActive !== 'all') {
            query.isActive = isActive === 'true';
        }

        if (search) {
            query.$or = [
                { firstName: { $regex: search, $options: 'i' } },
                { lastName: { $regex: search, $options: 'i' } },
                { email: { $regex: search, $options: 'i' } },
                { 'studentInfo.rollNumber': { $regex: search, $options: 'i' } }
            ];
        }

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const sortObject = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };

        const students = await User.find(query)
            .select('firstName lastName email phone studentInfo isActive createdAt')
            .sort(sortObject)
            .skip(skip)
            .limit(parseInt(limit));

        const total = await User.countDocuments(query);

        res.status(200).json({
            success: true,
            data: {
                course: {
                    _id: course._id,
                    name: course.name,
                    code: course.code
                },
                students,
                pagination: {
                    currentPage: parseInt(page),
                    totalPages: Math.ceil(total / parseInt(limit)),
                    totalStudents: total,
                    hasNextPage: skip + students.length < total,
                    hasPrevPage: parseInt(page) > 1
                }
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching course students',
            error: error.message
        });
    }
});

// @route   GET /api/courses/:id/subjects/:semester
// @desc    Get subjects for a specific semester in a course
// @access  Private
router.get('/:id/subjects/:semester', async (req, res) => {
    try {
        const { semester } = req.params;

        const course = await Course.findById(req.params.id)
            .populate({
                path: 'subjects.subject',
                select: 'name code credits type description faculty',
                populate: {
                    path: 'faculty.teacher',
                    select: 'firstName lastName email'
                }
            });

        if (!course) {
            return res.status(404).json({
                success: false,
                message: 'Course not found'
            });
        }

        // Filter subjects by semester
        const semesterSubjects = course.subjects
            .filter(s => s.semester === parseInt(semester))
            .map(s => ({
                ...s.subject.toObject(),
                semester: s.semester,
                isCore: s.isCore
            }));

        // Calculate semester credits
        const totalCredits = semesterSubjects.reduce((sum, subject) => sum + (subject.credits || 0), 0);

        res.status(200).json({
            success: true,
            data: {
                course: {
                    _id: course._id,
                    name: course.name,
                    code: course.code
                },
                semester: parseInt(semester),
                subjects: semesterSubjects,
                totalCredits
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching semester subjects',
            error: error.message
        });
    }
});

// @route   GET /api/courses/departments
// @desc    Get list of all departments
// @access  Private
router.get('/meta/departments', async (req, res) => {
    try {
        const departments = await Course.distinct('department');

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

// @route   PUT /api/courses/:id/coordinator
// @desc    Assign coordinator to course
// @access  Private (Admin)
router.put('/:id/coordinator', authorize('admin'), async (req, res) => {
    try {
        const { coordinatorId } = req.body;

        const course = await Course.findById(req.params.id);
        if (!course) {
            return res.status(404).json({
                success: false,
                message: 'Course not found'
            });
        }

        // Verify coordinator is a teacher
        const coordinator = await User.findById(coordinatorId);
        if (!coordinator || coordinator.role !== 'teacher') {
            return res.status(400).json({
                success: false,
                message: 'Coordinator must be a teacher'
            });
        }

        course.coordinatorId = coordinatorId;
        await course.save();
        await course.populate('coordinatorId', 'firstName lastName email');

        res.status(200).json({
            success: true,
            message: 'Course coordinator assigned successfully',
            data: { course }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error assigning coordinator',
            error: error.message
        });
    }
});

module.exports = router;
