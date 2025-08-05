const express = require('express');
const Result = require('../models/Result');
const User = require('../models/User');
const Course = require('../models/Course');
const Subject = require('../models/Subject');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

// @route   GET /api/analytics/overview
// @desc    Get system overview analytics
// @access  Private (Admin)
router.get('/overview', authorize('admin'), async (req, res) => {
    try {
        const [
            totalStudents,
            totalTeachers,
            totalCourses,
            totalSubjects,
            activeStudents,
            activeTeachers,
            totalResults,
            publishedResults
        ] = await Promise.all([
            User.countDocuments({ role: 'student' }),
            User.countDocuments({ role: 'teacher' }),
            Course.countDocuments(),
            Subject.countDocuments(),
            User.countDocuments({ role: 'student', isActive: true }),
            User.countDocuments({ role: 'teacher', isActive: true }),
            Result.countDocuments(),
            Result.countDocuments({ isPublished: true })
        ]);

        // Get recent registrations (last 30 days)
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const recentRegistrations = await User.countDocuments({
            createdAt: { $gte: thirtyDaysAgo }
        });

        // Get top performing students (based on overall percentage)
        const topStudents = await Result.aggregate([
            { $match: { isPublished: true } },
            {
                $group: {
                    _id: '$student',
                    averagePercentage: { $avg: '$percentage' },
                    totalSubjects: { $sum: 1 },
                    passedSubjects: {
                        $sum: { $cond: [{ $gte: ['$percentage', 40] }, 1, 0] }
                    }
                }
            },
            { $sort: { averagePercentage: -1 } },
            { $limit: 5 },
            {
                $lookup: {
                    from: 'users',
                    localField: '_id',
                    foreignField: '_id',
                    as: 'student'
                }
            },
            { $unwind: '$student' },
            {
                $project: {
                    student: {
                        _id: '$student._id',
                        name: { $concat: ['$student.firstName', ' ', '$student.lastName'] },
                        rollNumber: '$student.studentInfo.rollNumber'
                    },
                    averagePercentage: { $round: ['$averagePercentage', 2] },
                    totalSubjects: 1,
                    passedSubjects: 1
                }
            }
        ]);

        res.status(200).json({
            success: true,
            data: {
                overview: {
                    totalStudents,
                    totalTeachers,
                    totalCourses,
                    totalSubjects,
                    activeStudents,
                    activeTeachers,
                    totalResults,
                    publishedResults,
                    recentRegistrations
                },
                topStudents
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching overview analytics',
            error: error.message
        });
    }
});

// @route   GET /api/analytics/performance
// @desc    Get performance analytics
// @access  Private (Admin/Teacher)
router.get('/performance', authorize('admin', 'teacher'), async (req, res) => {
    try {
        const { academicYear, semester, course, subject } = req.query;

        let matchQuery = { isPublished: true };

        // Apply filters
        if (academicYear) matchQuery['academicYear.startYear'] = parseInt(academicYear);
        if (semester) matchQuery.semester = parseInt(semester);
        if (course) matchQuery.course = course;
        if (subject) matchQuery.subject = subject;

        // For teachers, filter by assigned subjects
        if (req.user.role === 'teacher') {
            const teacher = await User.findById(req.user.id);
            matchQuery.subject = subject ?
                (teacher.teacherInfo.assignedSubjects.includes(subject) ? subject : null) :
                { $in: teacher.teacherInfo.assignedSubjects };
        }

        // Subject-wise performance
        const subjectPerformance = await Result.aggregate([
            { $match: matchQuery },
            {
                $group: {
                    _id: '$subject',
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

        // Grade distribution across all subjects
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

        // Course-wise performance (if admin)
        let coursePerformance = [];
        if (req.user.role === 'admin') {
            coursePerformance = await Result.aggregate([
                { $match: matchQuery },
                {
                    $group: {
                        _id: '$course',
                        totalStudents: { $sum: 1 },
                        averagePercentage: { $avg: '$percentage' },
                        passedStudents: {
                            $sum: { $cond: [{ $gte: ['$percentage', 40] }, 1, 0] }
                        }
                    }
                },
                {
                    $lookup: {
                        from: 'courses',
                        localField: '_id',
                        foreignField: '_id',
                        as: 'course'
                    }
                },
                { $unwind: '$course' },
                {
                    $addFields: {
                        passPercentage: {
                            $multiply: [{ $divide: ['$passedStudents', '$totalStudents'] }, 100]
                        }
                    }
                },
                { $sort: { averagePercentage: -1 } }
            ]);
        }

        res.status(200).json({
            success: true,
            data: {
                subjectPerformance,
                gradeDistribution,
                coursePerformance
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching performance analytics',
            error: error.message
        });
    }
});

// @route   GET /api/analytics/trends
// @desc    Get performance trends over time
// @access  Private (Admin/Teacher)
router.get('/trends', authorize('admin', 'teacher'), async (req, res) => {
    try {
        const { subject, course } = req.query;

        let matchQuery = { isPublished: true };
        if (subject) matchQuery.subject = subject;
        if (course) matchQuery.course = course;

        // For teachers, filter by assigned subjects
        if (req.user.role === 'teacher') {
            const teacher = await User.findById(req.user.id);
            matchQuery.subject = subject ?
                (teacher.teacherInfo.assignedSubjects.includes(subject) ? subject : null) :
                { $in: teacher.teacherInfo.assignedSubjects };
        }

        // Semester-wise trends
        const semesterTrends = await Result.aggregate([
            { $match: matchQuery },
            {
                $group: {
                    _id: {
                        academicYear: '$academicYear.startYear',
                        semester: '$semester'
                    },
                    totalStudents: { $sum: 1 },
                    averagePercentage: { $avg: '$percentage' },
                    passedStudents: {
                        $sum: { $cond: [{ $gte: ['$percentage', 40] }, 1, 0] }
                    }
                }
            },
            {
                $addFields: {
                    passPercentage: {
                        $multiply: [{ $divide: ['$passedStudents', '$totalStudents'] }, 100]
                    },
                    period: {
                        $concat: [
                            { $toString: '$_id.academicYear' },
                            '-S',
                            { $toString: '$_id.semester' }
                        ]
                    }
                }
            },
            { $sort: { '_id.academicYear': 1, '_id.semester': 1 } }
        ]);

        // Monthly result entry trends (for admin)
        let monthlyTrends = [];
        if (req.user.role === 'admin') {
            monthlyTrends = await Result.aggregate([
                {
                    $group: {
                        _id: {
                            year: { $year: '$createdAt' },
                            month: { $month: '$createdAt' }
                        },
                        resultsEntered: { $sum: 1 },
                        publishedResults: {
                            $sum: { $cond: ['$isPublished', 1, 0] }
                        }
                    }
                },
                {
                    $addFields: {
                        period: {
                            $concat: [
                                { $toString: '$_id.year' },
                                '-',
                                {
                                    $cond: [
                                        { $lt: ['$_id.month', 10] },
                                        { $concat: ['0', { $toString: '$_id.month' }] },
                                        { $toString: '$_id.month' }
                                    ]
                                }
                            ]
                        }
                    }
                },
                { $sort: { '_id.year': 1, '_id.month': 1 } },
                { $limit: 12 } // Last 12 months
            ]);
        }

        res.status(200).json({
            success: true,
            data: {
                semesterTrends,
                monthlyTrends
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching trend analytics',
            error: error.message
        });
    }
});

// @route   GET /api/analytics/student/:studentId
// @desc    Get individual student analytics
// @access  Private (Student can only access own data)
router.get('/student/:studentId', async (req, res) => {
    try {
        const { studentId } = req.params;

        // Check access permissions
        if (req.user.role === 'student' && req.user.id !== studentId) {
            return res.status(403).json({
                success: false,
                message: 'Access denied'
            });
        }

        const student = await User.findById(studentId)
            .populate('studentInfo.currentClass', 'name code');

        if (!student || student.role !== 'student') {
            return res.status(404).json({
                success: false,
                message: 'Student not found'
            });
        }

        // Get all student results
        const results = await Result.find({
            student: studentId,
            isPublished: true
        })
            .populate('subject', 'name code credits')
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

        // Semester-wise performance
        const semesterWise = {};
        results.forEach(result => {
            const key = `${result.academicYear.startYear}-S${result.semester}`;
            if (!semesterWise[key]) {
                semesterWise[key] = {
                    academicYear: result.academicYear,
                    semester: result.semester,
                    subjects: 0,
                    passed: 0,
                    totalMarks: 0,
                    totalPossible: 0,
                    credits: 0,
                    earnedCredits: 0
                };
            }

            semesterWise[key].subjects++;
            if (result.status === 'pass') {
                semesterWise[key].passed++;
                semesterWise[key].earnedCredits += result.subject.credits;
            }
            semesterWise[key].totalMarks += result.totalMarks.obtained;
            semesterWise[key].totalPossible += result.totalMarks.total;
            semesterWise[key].credits += result.subject.credits;
        });

        // Calculate percentages for each semester
        Object.values(semesterWise).forEach(sem => {
            sem.percentage = sem.totalPossible > 0 ? (sem.totalMarks / sem.totalPossible) * 100 : 0;
            sem.sgpa = sem.earnedCredits > 0 ?
                results
                    .filter(r => `${r.academicYear.startYear}-S${r.semester}` === `${sem.academicYear.startYear}-S${sem.semester}` && r.status === 'pass')
                    .reduce((sum, r) => sum + (r.grade.points * r.subject.credits), 0) / sem.earnedCredits : 0;
        });

        // Grade distribution
        const gradeDistribution = {};
        results.forEach(result => {
            const grade = result.grade.letter;
            gradeDistribution[grade] = (gradeDistribution[grade] || 0) + 1;
        });

        // Subject-wise best performance
        const subjectWise = {};
        results.forEach(result => {
            const key = result.subject.code;
            if (!subjectWise[key] || result.percentage > subjectWise[key].percentage) {
                subjectWise[key] = {
                    subject: result.subject,
                    percentage: result.percentage,
                    grade: result.grade.letter,
                    status: result.status,
                    semester: result.semester,
                    academicYear: result.academicYear
                };
            }
        });

        // Performance trends (semester-wise percentage)
        const trends = Object.values(semesterWise)
            .sort((a, b) => {
                if (a.academicYear.startYear !== b.academicYear.startYear) {
                    return a.academicYear.startYear - b.academicYear.startYear;
                }
                return a.semester - b.semester;
            })
            .map(sem => ({
                period: `${sem.academicYear.startYear}-S${sem.semester}`,
                percentage: Math.round(sem.percentage * 100) / 100,
                sgpa: Math.round(sem.sgpa * 100) / 100
            }));

        res.status(200).json({
            success: true,
            data: {
                student: {
                    _id: student._id,
                    name: student.fullName,
                    rollNumber: student.studentInfo?.rollNumber,
                    course: student.studentInfo?.currentClass,
                    email: student.email
                },
                overall: {
                    totalSubjects,
                    passedSubjects,
                    totalCredits,
                    earnedCredits,
                    overallPercentage: Math.round(overallPercentage * 100) / 100,
                    cgpa: Math.round(cgpa * 100) / 100
                },
                semesterWise: Object.values(semesterWise),
                gradeDistribution,
                subjectWise: Object.values(subjectWise),
                trends
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching student analytics',
            error: error.message
        });
    }
});

// @route   GET /api/analytics/comparison
// @desc    Get comparative analytics between subjects/courses/semesters
// @access  Private (Admin/Teacher)
router.get('/comparison', authorize('admin', 'teacher'), async (req, res) => {
    try {
        const { type, ids, academicYear, semester } = req.query;

        if (!type || !ids) {
            return res.status(400).json({
                success: false,
                message: 'Comparison type and IDs are required'
            });
        }

        const idArray = ids.split(',');
        let matchQuery = { isPublished: true };

        if (academicYear) matchQuery['academicYear.startYear'] = parseInt(academicYear);
        if (semester) matchQuery.semester = parseInt(semester);

        let groupField, lookupCollection;

        switch (type) {
            case 'subjects':
                groupField = '$subject';
                lookupCollection = 'subjects';
                matchQuery.subject = { $in: idArray };
                break;
            case 'courses':
                groupField = '$course';
                lookupCollection = 'courses';
                matchQuery.course = { $in: idArray };
                break;
            default:
                return res.status(400).json({
                    success: false,
                    message: 'Invalid comparison type'
                });
        }

        // For teachers, filter by assigned subjects
        if (req.user.role === 'teacher') {
            const teacher = await User.findById(req.user.id);
            if (type === 'subjects') {
                matchQuery.subject = {
                    $in: idArray.filter(id => teacher.teacherInfo.assignedSubjects.includes(id))
                };
            }
        }

        const comparison = await Result.aggregate([
            { $match: matchQuery },
            {
                $group: {
                    _id: groupField,
                    totalStudents: { $sum: 1 },
                    averagePercentage: { $avg: '$percentage' },
                    highestPercentage: { $max: '$percentage' },
                    lowestPercentage: { $min: '$percentage' },
                    passedStudents: {
                        $sum: { $cond: [{ $gte: ['$percentage', 40] }, 1, 0] }
                    },
                    gradeDistribution: {
                        $push: '$grade.letter'
                    }
                }
            },
            {
                $lookup: {
                    from: lookupCollection,
                    localField: '_id',
                    foreignField: '_id',
                    as: 'details'
                }
            },
            { $unwind: '$details' },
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
            data: {
                type,
                comparison
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching comparison analytics',
            error: error.message
        });
    }
});

// @route   GET /api/analytics/export
// @desc    Export analytics data
// @access  Private (Admin)
router.get('/export', authorize('admin'), async (req, res) => {
    try {
        const { type, academicYear, semester, format = 'json' } = req.query;

        let data;

        switch (type) {
            case 'overview':
                // Get overview data for export
                data = await Result.aggregate([
                    {
                        $match: {
                            ...(academicYear && { 'academicYear.startYear': parseInt(academicYear) }),
                            ...(semester && { semester: parseInt(semester) }),
                            isPublished: true
                        }
                    },
                    {
                        $lookup: {
                            from: 'users',
                            localField: 'student',
                            foreignField: '_id',
                            as: 'studentDetails'
                        }
                    },
                    {
                        $lookup: {
                            from: 'subjects',
                            localField: 'subject',
                            foreignField: '_id',
                            as: 'subjectDetails'
                        }
                    },
                    {
                        $lookup: {
                            from: 'courses',
                            localField: 'course',
                            foreignField: '_id',
                            as: 'courseDetails'
                        }
                    },
                    { $unwind: '$studentDetails' },
                    { $unwind: '$subjectDetails' },
                    { $unwind: '$courseDetails' },
                    {
                        $project: {
                            studentName: {
                                $concat: ['$studentDetails.firstName', ' ', '$studentDetails.lastName']
                            },
                            rollNumber: '$studentDetails.studentInfo.rollNumber',
                            subjectName: '$subjectDetails.name',
                            subjectCode: '$subjectDetails.code',
                            courseName: '$courseDetails.name',
                            courseCode: '$courseDetails.code',
                            semester: 1,
                            academicYear: '$academicYear',
                            percentage: 1,
                            grade: '$grade.letter',
                            status: 1,
                            totalMarks: '$totalMarks.obtained',
                            maxMarks: '$totalMarks.total'
                        }
                    }
                ]);
                break;

            default:
                return res.status(400).json({
                    success: false,
                    message: 'Invalid export type'
                });
        }

        if (format === 'csv') {
            // Convert to CSV format
            const XLSX = require('xlsx');
            const worksheet = XLSX.utils.json_to_sheet(data);
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, 'Analytics');

            const fileName = `analytics_${type}_${Date.now()}.xlsx`;
            const filePath = path.join('uploads', 'temp', fileName);

            XLSX.writeFile(workbook, filePath);

            res.download(filePath, fileName, (err) => {
                if (err) {
                    console.error('Download error:', err);
                }
                // Clean up file after download
                require('fs').unlinkSync(filePath);
            });
        } else {
            res.status(200).json({
                success: true,
                data
            });
        }
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error exporting analytics data',
            error: error.message
        });
    }
});

module.exports = router;
