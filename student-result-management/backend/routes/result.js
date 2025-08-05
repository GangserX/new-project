const express = require('express');
const Result = require('../models/Result');
const User = require('../models/User');
const Subject = require('../models/Subject');
const Course = require('../models/Course');
const { authenticate, authorize, checkTeacherAssignment } = require('../middleware/auth');
const { validateResult } = require('../middleware/validation');

const router = express.Router();

router.use(authenticate);

// @route   GET /api/results
// @desc    Get results with filtering
// @access  Private (All roles with appropriate filters)
router.get('/', async (req, res) => {
    try {
        const {
            student,
            subject,
            course,
            semester,
            academicYear,
            status,
            isPublished,
            page = 1,
            limit = 20,
            sortBy = 'createdAt',
            sortOrder = 'desc'
        } = req.query;

        let query = {};

        // Role-based filtering
        if (req.user.role === 'student') {
            query.student = req.user.id;
            query.isPublished = true; // Students can only see published results
        } else if (req.user.role === 'teacher') {
            const teacher = await User.findById(req.user.id);
            query.subject = { $in: teacher.teacherInfo.assignedSubjects };
        }
        // Admin can see all results

        // Apply additional filters
        if (student && req.user.role !== 'student') query.student = student;
        if (subject) query.subject = subject;
        if (course) query.course = course;
        if (semester) query.semester = parseInt(semester);
        if (academicYear) query['academicYear.startYear'] = parseInt(academicYear);
        if (status) query.status = status;
        if (isPublished !== undefined && req.user.role !== 'student') {
            query.isPublished = isPublished === 'true';
        }

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const sortObject = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };

        const results = await Result.find(query)
            .populate('student', 'firstName lastName email studentInfo.rollNumber')
            .populate('subject', 'name code')
            .populate('course', 'name code')
            .populate('enteredBy', 'firstName lastName')
            .sort(sortObject)
            .skip(skip)
            .limit(parseInt(limit));

        const total = await Result.countDocuments(query);

        res.status(200).json({
            success: true,
            data: {
                results,
                pagination: {
                    currentPage: parseInt(page),
                    totalPages: Math.ceil(total / parseInt(limit)),
                    totalResults: total,
                    hasNextPage: skip + results.length < total,
                    hasPrevPage: parseInt(page) > 1
                }
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching results',
            error: error.message
        });
    }
});

// @route   GET /api/results/:id
// @desc    Get single result
// @access  Private
router.get('/:id', async (req, res) => {
    try {
        const result = await Result.findById(req.params.id)
            .populate('student', 'firstName lastName email studentInfo.rollNumber studentInfo.currentClass')
            .populate('subject', 'name code credits type assessment')
            .populate('course', 'name code')
            .populate('enteredBy', 'firstName lastName')
            .populate('modifiedBy', 'firstName lastName');

        if (!result) {
            return res.status(404).json({
                success: false,
                message: 'Result not found'
            });
        }

        // Check access permissions
        if (req.user.role === 'student' && !result.student._id.equals(req.user.id)) {
            return res.status(403).json({
                success: false,
                message: 'Access denied'
            });
        }

        if (req.user.role === 'teacher') {
            const teacher = await User.findById(req.user.id);
            if (!teacher.teacherInfo.assignedSubjects.includes(result.subject._id)) {
                return res.status(403).json({
                    success: false,
                    message: 'Access denied'
                });
            }
        }

        res.status(200).json({
            success: true,
            data: { result }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching result',
            error: error.message
        });
    }
});

// @route   POST /api/results
// @desc    Create new result
// @access  Private (Teacher/Admin)
router.post('/', authorize('teacher', 'admin'), checkTeacherAssignment, validateResult, async (req, res) => {
    try {
        const resultData = {
            ...req.body,
            enteredBy: req.user.id
        };

        // Check if result already exists
        const existingResult = await Result.findOne({
            student: resultData.student,
            subject: resultData.subject,
            semester: resultData.semester,
            'academicYear.startYear': resultData.academicYear.startYear
        });

        if (existingResult) {
            return res.status(400).json({
                success: false,
                message: 'Result already exists for this student, subject, and semester'
            });
        }

        const result = await Result.create(resultData);
        await result.populate('student subject course enteredBy');

        res.status(201).json({
            success: true,
            message: 'Result created successfully',
            data: { result }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error creating result',
            error: error.message
        });
    }
});

// @route   PUT /api/results/:id
// @desc    Update result
// @access  Private (Teacher/Admin)
router.put('/:id', authorize('teacher', 'admin'), async (req, res) => {
    try {
        const result = await Result.findById(req.params.id);

        if (!result) {
            return res.status(404).json({
                success: false,
                message: 'Result not found'
            });
        }

        // Check if result is locked
        if (result.isLocked) {
            return res.status(400).json({
                success: false,
                message: 'This result is locked and cannot be modified'
            });
        }

        // Check permissions for teachers
        if (req.user.role === 'teacher') {
            const teacher = await User.findById(req.user.id);
            if (!result.enteredBy.equals(req.user.id) &&
                !teacher.teacherInfo.assignedSubjects.includes(result.subject)) {
                return res.status(403).json({
                    success: false,
                    message: 'You can only update results you entered or for subjects you are assigned to'
                });
            }
        }

        const updatedResult = await Result.findByIdAndUpdate(
            req.params.id,
            { ...req.body, modifiedBy: req.user.id },
            { new: true, runValidators: true }
        ).populate('student subject course enteredBy modifiedBy');

        res.status(200).json({
            success: true,
            message: 'Result updated successfully',
            data: { result: updatedResult }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error updating result',
            error: error.message
        });
    }
});

// @route   DELETE /api/results/:id
// @desc    Delete result
// @access  Private (Teacher/Admin)
router.delete('/:id', authorize('teacher', 'admin'), async (req, res) => {
    try {
        const result = await Result.findById(req.params.id);

        if (!result) {
            return res.status(404).json({
                success: false,
                message: 'Result not found'
            });
        }

        // Check if result is locked or published
        if (result.isLocked || result.isPublished) {
            return res.status(400).json({
                success: false,
                message: 'This result is locked/published and cannot be deleted'
            });
        }

        // Check permissions for teachers
        if (req.user.role === 'teacher' && !result.enteredBy.equals(req.user.id)) {
            return res.status(403).json({
                success: false,
                message: 'You can only delete results you entered'
            });
        }

        await Result.findByIdAndDelete(req.params.id);

        res.status(200).json({
            success: true,
            message: 'Result deleted successfully'
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error deleting result',
            error: error.message
        });
    }
});

// @route   PUT /api/results/:id/publish
// @desc    Publish result
// @access  Private (Teacher/Admin)
router.put('/:id/publish', authorize('teacher', 'admin'), async (req, res) => {
    try {
        const result = await Result.findById(req.params.id);

        if (!result) {
            return res.status(404).json({
                success: false,
                message: 'Result not found'
            });
        }

        if (result.isPublished) {
            return res.status(400).json({
                success: false,
                message: 'Result is already published'
            });
        }

        // Check permissions for teachers
        if (req.user.role === 'teacher') {
            const teacher = await User.findById(req.user.id);
            if (!teacher.teacherInfo.assignedSubjects.includes(result.subject)) {
                return res.status(403).json({
                    success: false,
                    message: 'You can only publish results for subjects you are assigned to'
                });
            }
        }

        result.isPublished = true;
        result.publishedDate = new Date();
        await result.save();

        res.status(200).json({
            success: true,
            message: 'Result published successfully',
            data: { result }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error publishing result',
            error: error.message
        });
    }
});

// @route   PUT /api/results/:id/lock
// @desc    Lock result
// @access  Private (Admin)
router.put('/:id/lock', authorize('admin'), async (req, res) => {
    try {
        const result = await Result.findById(req.params.id);

        if (!result) {
            return res.status(404).json({
                success: false,
                message: 'Result not found'
            });
        }

        result.isLocked = true;
        await result.save();

        res.status(200).json({
            success: true,
            message: 'Result locked successfully',
            data: { result }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error locking result',
            error: error.message
        });
    }
});

// @route   POST /api/results/bulk-publish
// @desc    Bulk publish results
// @access  Private (Teacher/Admin)
router.post('/bulk-publish', authorize('teacher', 'admin'), async (req, res) => {
    try {
        const { resultIds, subject, course, semester, academicYear } = req.body;

        let query = {};

        if (resultIds && Array.isArray(resultIds)) {
            query._id = { $in: resultIds };
        } else {
            // Bulk publish by criteria
            if (subject) query.subject = subject;
            if (course) query.course = course;
            if (semester) query.semester = parseInt(semester);
            if (academicYear) query['academicYear.startYear'] = parseInt(academicYear);
        }

        // For teachers, only allow publishing their subjects
        if (req.user.role === 'teacher') {
            const teacher = await User.findById(req.user.id);
            query.subject = query.subject ?
                { $in: [query.subject].filter(id => teacher.teacherInfo.assignedSubjects.includes(id)) } :
                { $in: teacher.teacherInfo.assignedSubjects };
        }

        const updateResult = await Result.updateMany(
            { ...query, isPublished: false },
            {
                isPublished: true,
                publishedDate: new Date()
            }
        );

        res.status(200).json({
            success: true,
            message: `${updateResult.modifiedCount} results published successfully`,
            data: { publishedCount: updateResult.modifiedCount }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error bulk publishing results',
            error: error.message
        });
    }
});

// @route   GET /api/results/summary/:studentId
// @desc    Get result summary for a student
// @access  Private
router.get('/summary/:studentId', async (req, res) => {
    try {
        const { studentId } = req.params;

        // Check access permissions
        if (req.user.role === 'student' && req.user.id !== studentId) {
            return res.status(403).json({
                success: false,
                message: 'Access denied'
            });
        }

        const results = await Result.find({
            student: studentId,
            isPublished: true
        })
            .populate('subject', 'name credits')
            .sort({ 'academicYear.startYear': 1, semester: 1 });

        // Calculate overall statistics
        const totalSubjects = results.length;
        const passedSubjects = results.filter(r => r.status === 'pass').length;
        const totalCredits = results.reduce((sum, r) => sum + (r.subject.credits || 0), 0);
        const earnedCredits = results
            .filter(r => r.status === 'pass')
            .reduce((sum, r) => sum + (r.subject.credits || 0), 0);

        const totalMarks = results.reduce((sum, r) => sum + r.totalMarks.obtained, 0);
        const totalPossible = results.reduce((sum, r) => sum + r.totalMarks.total, 0);
        const overallPercentage = totalPossible > 0 ? (totalMarks / totalPossible) * 100 : 0;

        // Calculate CGPA
        const totalGradePoints = results
            .filter(r => r.status === 'pass')
            .reduce((sum, r) => sum + (r.grade.points * r.subject.credits), 0);
        const cgpa = earnedCredits > 0 ? totalGradePoints / earnedCredits : 0;

        // Semester-wise breakdown
        const semesterWise = {};
        results.forEach(result => {
            const key = `${result.academicYear.startYear}-S${result.semester}`;
            if (!semesterWise[key]) {
                semesterWise[key] = {
                    academicYear: result.academicYear,
                    semester: result.semester,
                    subjects: 0,
                    passed: 0,
                    credits: 0,
                    earnedCredits: 0,
                    percentage: 0
                };
            }

            semesterWise[key].subjects++;
            if (result.status === 'pass') {
                semesterWise[key].passed++;
                semesterWise[key].earnedCredits += result.subject.credits;
            }
            semesterWise[key].credits += result.subject.credits;
        });

        res.status(200).json({
            success: true,
            data: {
                overall: {
                    totalSubjects,
                    passedSubjects,
                    totalCredits,
                    earnedCredits,
                    overallPercentage: Math.round(overallPercentage * 100) / 100,
                    cgpa: Math.round(cgpa * 100) / 100
                },
                semesterWise: Object.values(semesterWise),
                latestResults: results.slice(-5) // Last 5 results
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching result summary',
            error: error.message
        });
    }
});

module.exports = router;
