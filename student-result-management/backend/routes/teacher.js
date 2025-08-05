const express = require('express');
const User = require('../models/User');
const Course = require('../models/Course');
const Subject = require('../models/Subject');
const Result = require('../models/Result');
const { authenticate, authorize, checkTeacherAssignment } = require('../middleware/auth');
const { validateResult } = require('../middleware/validation');
const { uploadSingle } = require('../middleware/upload');
const XLSX = require('xlsx');

const router = express.Router();

// Apply authentication and teacher authorization to all routes
router.use(authenticate);
router.use(authorize('teacher', 'admin'));

// @route   GET /api/teacher/profile
// @desc    Get teacher profile with assignments
// @access  Private (Teacher)
router.get('/profile', async (req, res) => {
    try {
        const teacher = await User.findById(req.user.id)
            .populate('teacherInfo.assignedSubjects', 'name code credits type')
            .populate('teacherInfo.assignedClasses', 'name code department');

        if (!teacher || teacher.role !== 'teacher') {
            return res.status(404).json({
                success: false,
                message: 'Teacher profile not found'
            });
        }

        res.status(200).json({
            success: true,
            data: { teacher }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching teacher profile',
            error: error.message
        });
    }
});

// @route   GET /api/teacher/assignments
// @desc    Get teacher's subject and class assignments
// @access  Private (Teacher)
router.get('/assignments', async (req, res) => {
    try {
        const teacher = await User.findById(req.user.id)
            .populate({
                path: 'teacherInfo.assignedSubjects',
                select: 'name code credits type department',
                populate: {
                    path: 'faculty.teacher',
                    select: 'firstName lastName'
                }
            })
            .populate({
                path: 'teacherInfo.assignedClasses',
                select: 'name code department currentEnrollment maxStudents'
            });

        if (!teacher || teacher.role !== 'teacher') {
            return res.status(404).json({
                success: false,
                message: 'Teacher not found'
            });
        }

        // Get students count for each assigned class
        const classesWithStudents = await Promise.all(
            teacher.teacherInfo.assignedClasses.map(async (classInfo) => {
                const studentCount = await User.countDocuments({
                    role: 'student',
                    'studentInfo.currentClass': classInfo._id,
                    isActive: true
                });
                return {
                    ...classInfo.toObject(),
                    currentEnrollment: studentCount
                };
            })
        );

        res.status(200).json({
            success: true,
            data: {
                assignedSubjects: teacher.teacherInfo.assignedSubjects,
                assignedClasses: classesWithStudents
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching assignments',
            error: error.message
        });
    }
});

// @route   GET /api/teacher/students
// @desc    Get students in teacher's assigned classes
// @access  Private (Teacher)
router.get('/students', async (req, res) => {
    try {
        const { courseId, search, page = 1, limit = 20 } = req.query;

        const teacher = await User.findById(req.user.id);
        let query = {
            role: 'student',
            isActive: true
        };

        // Filter by assigned classes only
        if (courseId) {
            // Check if teacher is assigned to this course
            if (!teacher.teacherInfo.assignedClasses.includes(courseId)) {
                return res.status(403).json({
                    success: false,
                    message: 'You are not assigned to this course'
                });
            }
            query['studentInfo.currentClass'] = courseId;
        } else {
            query['studentInfo.currentClass'] = { $in: teacher.teacherInfo.assignedClasses };
        }

        // Add search functionality
        if (search) {
            query.$or = [
                { firstName: { $regex: search, $options: 'i' } },
                { lastName: { $regex: search, $options: 'i' } },
                { email: { $regex: search, $options: 'i' } },
                { 'studentInfo.rollNumber': { $regex: search, $options: 'i' } }
            ];
        }

        const skip = (parseInt(page) - 1) * parseInt(limit);

        const students = await User.find(query)
            .populate('studentInfo.currentClass', 'name code')
            .select('firstName lastName email studentInfo.rollNumber studentInfo.currentClass')
            .sort({ 'studentInfo.rollNumber': 1 })
            .skip(skip)
            .limit(parseInt(limit));

        const total = await User.countDocuments(query);

        res.status(200).json({
            success: true,
            data: {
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
            message: 'Error fetching students',
            error: error.message
        });
    }
});

// @route   GET /api/teacher/results
// @desc    Get results for teacher's subjects
// @access  Private (Teacher)
router.get('/results', checkTeacherAssignment, async (req, res) => {
    try {
        const {
            subjectId,
            courseId,
            semester,
            academicYear,
            studentId,
            page = 1,
            limit = 20
        } = req.query;

        const teacher = await User.findById(req.user.id);
        let query = {};

        // Filter by teacher's assigned subjects
        if (subjectId) {
            if (!teacher.teacherInfo.assignedSubjects.includes(subjectId)) {
                return res.status(403).json({
                    success: false,
                    message: 'You are not assigned to this subject'
                });
            }
            query.subject = subjectId;
        } else {
            query.subject = { $in: teacher.teacherInfo.assignedSubjects };
        }

        // Additional filters
        if (courseId) query.course = courseId;
        if (semester) query.semester = parseInt(semester);
        if (academicYear) query['academicYear.startYear'] = parseInt(academicYear);
        if (studentId) query.student = studentId;
        query.enteredBy = req.user.id; // Only show results entered by this teacher

        const skip = (parseInt(page) - 1) * parseInt(limit);

        const results = await Result.find(query)
            .populate('student', 'firstName lastName studentInfo.rollNumber')
            .populate('subject', 'name code')
            .populate('course', 'name code')
            .sort({ createdAt: -1 })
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

// @route   POST /api/teacher/results
// @desc    Add/update student result
// @access  Private (Teacher)
router.post('/results', checkTeacherAssignment, validateResult, async (req, res) => {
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
            academicYear: resultData.academicYear
        });

        let result;
        if (existingResult) {
            // Update existing result
            result = await Result.findByIdAndUpdate(
                existingResult._id,
                { ...resultData, modifiedBy: req.user.id },
                { new: true, runValidators: true }
            ).populate('student subject course');
        } else {
            // Create new result
            result = await Result.create(resultData);
            await result.populate('student subject course');
        }

        res.status(existingResult ? 200 : 201).json({
            success: true,
            message: existingResult ? 'Result updated successfully' : 'Result added successfully',
            data: { result }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error saving result',
            error: error.message
        });
    }
});

// @route   PUT /api/teacher/results/:id
// @desc    Update specific result
// @access  Private (Teacher)
router.put('/results/:id', checkTeacherAssignment, async (req, res) => {
    try {
        const result = await Result.findById(req.params.id);

        if (!result) {
            return res.status(404).json({
                success: false,
                message: 'Result not found'
            });
        }

        // Check if teacher owns this result or is assigned to the subject
        const teacher = await User.findById(req.user.id);
        if (!result.enteredBy.equals(req.user.id) &&
            !teacher.teacherInfo.assignedSubjects.includes(result.subject)) {
            return res.status(403).json({
                success: false,
                message: 'You can only update results you entered or for subjects you are assigned to'
            });
        }

        // Check if result is locked
        if (result.isLocked) {
            return res.status(400).json({
                success: false,
                message: 'This result is locked and cannot be modified'
            });
        }

        const updatedResult = await Result.findByIdAndUpdate(
            req.params.id,
            { ...req.body, modifiedBy: req.user.id },
            { new: true, runValidators: true }
        ).populate('student subject course');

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

// @route   DELETE /api/teacher/results/:id
// @desc    Delete result
// @access  Private (Teacher)
router.delete('/results/:id', async (req, res) => {
    try {
        const result = await Result.findById(req.params.id);

        if (!result) {
            return res.status(404).json({
                success: false,
                message: 'Result not found'
            });
        }

        // Check if teacher owns this result
        if (!result.enteredBy.equals(req.user.id)) {
            return res.status(403).json({
                success: false,
                message: 'You can only delete results you entered'
            });
        }

        // Check if result is locked or published
        if (result.isLocked || result.isPublished) {
            return res.status(400).json({
                success: false,
                message: 'This result is locked/published and cannot be deleted'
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

// @route   POST /api/teacher/results/bulk-upload
// @desc    Bulk upload results via Excel/CSV
// @access  Private (Teacher)
router.post('/results/bulk-upload', uploadSingle('resultsFile'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Please upload a file'
            });
        }

        const { subjectId, courseId, semester, academicYear } = req.body;

        // Verify teacher assignment
        const teacher = await User.findById(req.user.id);
        if (!teacher.teacherInfo.assignedSubjects.includes(subjectId)) {
            return res.status(403).json({
                success: false,
                message: 'You are not assigned to this subject'
            });
        }

        // Read Excel file
        const workbook = XLSX.readFile(req.file.path);
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const data = XLSX.utils.sheet_to_json(worksheet);

        const results = [];
        const errors = [];

        for (let i = 0; i < data.length; i++) {
            const row = data[i];
            try {
                // Find student by roll number or email
                const student = await User.findOne({
                    $or: [
                        { 'studentInfo.rollNumber': row.rollNumber },
                        { email: row.email }
                    ],
                    role: 'student'
                });

                if (!student) {
                    errors.push(`Row ${i + 2}: Student not found - ${row.rollNumber || row.email}`);
                    continue;
                }

                const resultData = {
                    student: student._id,
                    subject: subjectId,
                    course: courseId,
                    semester: parseInt(semester),
                    academicYear: {
                        startYear: parseInt(academicYear),
                        endYear: parseInt(academicYear) + 1
                    },
                    marks: {
                        theory: {
                            internal: {
                                obtained: parseFloat(row.theoryInternal) || 0,
                                total: parseFloat(row.theoryInternalTotal) || 0
                            },
                            external: {
                                obtained: parseFloat(row.theoryExternal) || 0,
                                total: parseFloat(row.theoryExternalTotal) || 100
                            }
                        },
                        practical: {
                            internal: {
                                obtained: parseFloat(row.practicalInternal) || 0,
                                total: parseFloat(row.practicalInternalTotal) || 0
                            },
                            external: {
                                obtained: parseFloat(row.practicalExternal) || 0,
                                total: parseFloat(row.practicalExternalTotal) || 0
                            }
                        }
                    },
                    attendance: {
                        classesAttended: parseInt(row.classesAttended) || 0,
                        totalClasses: parseInt(row.totalClasses) || 0
                    },
                    enteredBy: req.user.id
                };

                // Check if result already exists
                const existingResult = await Result.findOne({
                    student: student._id,
                    subject: subjectId,
                    semester: parseInt(semester),
                    'academicYear.startYear': parseInt(academicYear)
                });

                if (existingResult) {
                    await Result.findByIdAndUpdate(existingResult._id, resultData);
                    results.push({ ...resultData, action: 'updated' });
                } else {
                    await Result.create(resultData);
                    results.push({ ...resultData, action: 'created' });
                }
            } catch (error) {
                errors.push(`Row ${i + 2}: ${error.message}`);
            }
        }

        // Clean up uploaded file
        require('fs').unlinkSync(req.file.path);

        res.status(200).json({
            success: true,
            message: 'Bulk upload completed',
            data: {
                processed: results.length,
                errors: errors.length,
                results: results.map(r => r.action),
                errorDetails: errors
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error processing bulk upload',
            error: error.message
        });
    }
});

// @route   GET /api/teacher/analytics/subject/:subjectId
// @desc    Get analytics for a specific subject
// @access  Private (Teacher)
router.get('/analytics/subject/:subjectId', checkTeacherAssignment, async (req, res) => {
    try {
        const { subjectId } = req.params;
        const { semester, academicYear } = req.query;

        // Verify teacher is assigned to this subject
        const teacher = await User.findById(req.user.id);
        if (!teacher.teacherInfo.assignedSubjects.includes(subjectId)) {
            return res.status(403).json({
                success: false,
                message: 'You are not assigned to this subject'
            });
        }

        const matchQuery = { subject: subjectId };
        if (semester) matchQuery.semester = parseInt(semester);
        if (academicYear) matchQuery['academicYear.startYear'] = parseInt(academicYear);

        const analytics = await Result.aggregate([
            { $match: matchQuery },
            {
                $group: {
                    _id: null,
                    totalStudents: { $sum: 1 },
                    averagePercentage: { $avg: '$percentage' },
                    highestPercentage: { $max: '$percentage' },
                    lowestPercentage: { $min: '$percentage' },
                    passedStudents: {
                        $sum: { $cond: [{ $gte: ['$percentage', 40] }, 1, 0] }
                    },
                    grades: {
                        $push: '$grade.letter'
                    }
                }
            }
        ]);

        // Get grade distribution
        const gradeDistribution = await Result.aggregate([
            { $match: matchQuery },
            {
                $group: {
                    _id: '$grade.letter',
                    count: { $sum: 1 }
                }
            },
            { $sort: { _id: 1 } }
        ]);

        // Get top performers
        const topPerformers = await Result.find(matchQuery)
            .populate('student', 'firstName lastName studentInfo.rollNumber')
            .sort({ percentage: -1 })
            .limit(5);

        const analyticsData = analytics[0] || {
            totalStudents: 0,
            averagePercentage: 0,
            highestPercentage: 0,
            lowestPercentage: 0,
            passedStudents: 0
        };

        analyticsData.passPercentage = analyticsData.totalStudents > 0 ?
            (analyticsData.passedStudents / analyticsData.totalStudents) * 100 : 0;

        res.status(200).json({
            success: true,
            data: {
                analytics: analyticsData,
                gradeDistribution,
                topPerformers
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching subject analytics',
            error: error.message
        });
    }
});

// @route   GET /api/teacher/download-template
// @desc    Download Excel template for bulk upload
// @access  Private (Teacher)
router.get('/download-template', (req, res) => {
    try {
        const templateData = [
            ['rollNumber', 'email', 'theoryInternal', 'theoryInternalTotal', 'theoryExternal', 'theoryExternalTotal', 'practicalInternal', 'practicalInternalTotal', 'practicalExternal', 'practicalExternalTotal', 'classesAttended', 'totalClasses'],
            ['ST001', 'student1@example.com', '25', '30', '65', '100', '20', '25', '22', '25', '85', '90'],
            ['ST002', 'student2@example.com', '28', '30', '72', '100', '23', '25', '24', '25', '88', '90']
        ];

        const workbook = XLSX.utils.book_new();
        const worksheet = XLSX.utils.aoa_to_sheet(templateData);
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Results Template');

        const fileName = `results_template_${Date.now()}.xlsx`;
        const filePath = path.join('uploads', 'temp', fileName);

        XLSX.writeFile(workbook, filePath);

        res.download(filePath, fileName, (err) => {
            if (err) {
                console.error('Download error:', err);
            }
            // Clean up file after download
            require('fs').unlinkSync(filePath);
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error generating template',
            error: error.message
        });
    }
});

module.exports = router;
