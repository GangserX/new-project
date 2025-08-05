const express = require('express');
const User = require('../models/User');
const Result = require('../models/Result');
const Course = require('../models/Course');
const Subject = require('../models/Subject');
const { authenticate, authorize, checkOwnership } = require('../middleware/auth');
const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');

const router = express.Router();

// Apply authentication and student authorization to all routes
router.use(authenticate);
router.use(authorize('student', 'admin'));

// @route   GET /api/student/profile
// @desc    Get student profile
// @access  Private (Student)
router.get('/profile', async (req, res) => {
    try {
        const student = await User.findById(req.user.id)
            .populate('studentInfo.currentClass', 'name code department duration subjects')
            .populate({
                path: 'studentInfo.currentClass',
                populate: {
                    path: 'subjects.subject',
                    select: 'name code credits type'
                }
            });

        if (!student || student.role !== 'student') {
            return res.status(404).json({
                success: false,
                message: 'Student profile not found'
            });
        }

        res.status(200).json({
            success: true,
            data: { student }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching student profile',
            error: error.message
        });
    }
});

// @route   PUT /api/student/profile
// @desc    Update student profile (limited fields)
// @access  Private (Student)
router.put('/profile', async (req, res) => {
    try {
        // Only allow updating specific fields
        const allowedFields = ['phone', 'studentInfo.address', 'studentInfo.parentContact'];
        const updates = {};

        allowedFields.forEach(field => {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        });

        const student = await User.findByIdAndUpdate(
            req.user.id,
            updates,
            { new: true, runValidators: true }
        ).populate('studentInfo.currentClass');

        res.status(200).json({
            success: true,
            message: 'Profile updated successfully',
            data: { student }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error updating profile',
            error: error.message
        });
    }
});

// @route   GET /api/student/results
// @desc    Get student's results
// @access  Private (Student)
router.get('/results', async (req, res) => {
    try {
        const { semester, academicYear, subject } = req.query;

        const query = { student: req.user.id, isPublished: true };

        if (semester) query.semester = parseInt(semester);
        if (academicYear) query['academicYear.startYear'] = parseInt(academicYear);
        if (subject) query.subject = subject;

        const results = await Result.find(query)
            .populate('subject', 'name code credits type')
            .populate('course', 'name code')
            .sort({ 'academicYear.startYear': -1, semester: -1 });

        // Group results by academic year and semester
        const groupedResults = results.reduce((acc, result) => {
            const key = `${result.academicYear.startYear}-${result.academicYear.endYear}_S${result.semester}`;
            if (!acc[key]) {
                acc[key] = {
                    academicYear: result.academicYear,
                    semester: result.semester,
                    results: []
                };
            }
            acc[key].results.push(result);
            return acc;
        }, {});

        res.status(200).json({
            success: true,
            data: {
                results: groupedResults,
                totalResults: results.length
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

// @route   GET /api/student/results/semester/:semester/year/:year
// @desc    Get results for specific semester and year
// @access  Private (Student)
router.get('/results/semester/:semester/year/:year', async (req, res) => {
    try {
        const { semester, year } = req.params;

        const results = await Result.find({
            student: req.user.id,
            semester: parseInt(semester),
            'academicYear.startYear': parseInt(year),
            isPublished: true
        })
            .populate('subject', 'name code credits type')
            .populate('course', 'name code')
            .sort({ 'subject.name': 1 });

        // Calculate semester statistics
        const totalSubjects = results.length;
        const passedSubjects = results.filter(r => r.status === 'pass').length;
        const failedSubjects = totalSubjects - passedSubjects;
        const totalCredits = results.reduce((sum, r) => sum + (r.subject.credits || 0), 0);
        const earnedCredits = results
            .filter(r => r.status === 'pass')
            .reduce((sum, r) => sum + (r.subject.credits || 0), 0);

        const totalMarks = results.reduce((sum, r) => sum + r.totalMarks.obtained, 0);
        const totalPossible = results.reduce((sum, r) => sum + r.totalMarks.total, 0);
        const overallPercentage = totalPossible > 0 ? (totalMarks / totalPossible) * 100 : 0;

        // Calculate CGPA (assuming 10-point scale)
        const totalGradePoints = results.reduce((sum, r) => sum + (r.grade.points * r.subject.credits), 0);
        const cgpa = totalCredits > 0 ? totalGradePoints / totalCredits : 0;

        res.status(200).json({
            success: true,
            data: {
                results,
                statistics: {
                    totalSubjects,
                    passedSubjects,
                    failedSubjects,
                    totalCredits,
                    earnedCredits,
                    overallPercentage: Math.round(overallPercentage * 100) / 100,
                    cgpa: Math.round(cgpa * 100) / 100
                }
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching semester results',
            error: error.message
        });
    }
});

// @route   GET /api/student/transcript
// @desc    Get complete academic transcript
// @access  Private (Student)
router.get('/transcript', async (req, res) => {
    try {
        const student = await User.findById(req.user.id)
            .populate('studentInfo.currentClass', 'name code duration');

        const allResults = await Result.find({
            student: req.user.id,
            isPublished: true
        })
            .populate('subject', 'name code credits type')
            .populate('course', 'name code')
            .sort({ 'academicYear.startYear': 1, semester: 1 });

        // Group results by academic year and semester
        const transcript = {};
        let overallCredits = 0;
        let overallGradePoints = 0;
        let overallPercentage = 0;
        let totalMarks = 0;
        let totalPossible = 0;

        allResults.forEach(result => {
            const yearKey = `${result.academicYear.startYear}-${result.academicYear.endYear}`;
            const semesterKey = `semester_${result.semester}`;

            if (!transcript[yearKey]) {
                transcript[yearKey] = {};
            }

            if (!transcript[yearKey][semesterKey]) {
                transcript[yearKey][semesterKey] = {
                    results: [],
                    credits: 0,
                    gradePoints: 0,
                    sgpa: 0
                };
            }

            transcript[yearKey][semesterKey].results.push(result);

            if (result.status === 'pass') {
                const credits = result.subject.credits || 0;
                const gradePoints = result.grade.points || 0;

                transcript[yearKey][semesterKey].credits += credits;
                transcript[yearKey][semesterKey].gradePoints += (gradePoints * credits);

                overallCredits += credits;
                overallGradePoints += (gradePoints * credits);
            }

            totalMarks += result.totalMarks.obtained;
            totalPossible += result.totalMarks.total;
        });

        // Calculate SGPA for each semester
        Object.keys(transcript).forEach(year => {
            Object.keys(transcript[year]).forEach(semester => {
                const semData = transcript[year][semester];
                if (semData.credits > 0) {
                    semData.sgpa = Math.round((semData.gradePoints / semData.credits) * 100) / 100;
                }
            });
        });

        // Calculate overall CGPA and percentage
        const cgpa = overallCredits > 0 ? overallGradePoints / overallCredits : 0;
        overallPercentage = totalPossible > 0 ? (totalMarks / totalPossible) * 100 : 0;

        res.status(200).json({
            success: true,
            data: {
                student: {
                    name: student.fullName,
                    rollNumber: student.studentInfo?.rollNumber,
                    course: student.studentInfo?.currentClass,
                    email: student.email
                },
                transcript,
                summary: {
                    totalCredits: overallCredits,
                    cgpa: Math.round(cgpa * 100) / 100,
                    overallPercentage: Math.round(overallPercentage * 100) / 100,
                    totalSubjects: allResults.length,
                    passedSubjects: allResults.filter(r => r.status === 'pass').length
                }
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching transcript',
            error: error.message
        });
    }
});

// @route   GET /api/student/marksheet/:semester/:year
// @desc    Download marksheet for specific semester
// @access  Private (Student)
router.get('/marksheet/:semester/:year', async (req, res) => {
    try {
        const { semester, year } = req.params;

        const student = await User.findById(req.user.id)
            .populate('studentInfo.currentClass', 'name code');

        const results = await Result.find({
            student: req.user.id,
            semester: parseInt(semester),
            'academicYear.startYear': parseInt(year),
            isPublished: true
        })
            .populate('subject', 'name code credits')
            .populate('course', 'name code')
            .sort({ 'subject.name': 1 });

        if (results.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'No results found for the specified semester and year'
            });
        }

        // Create PDF
        const doc = new PDFDocument();
        const fileName = `marksheet_${student.studentInfo?.rollNumber || student._id}_S${semester}_${year}.pdf`;
        const filePath = path.join('uploads', 'temp', fileName);

        // Ensure directory exists
        const uploadDir = path.dirname(filePath);
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }

        doc.pipe(fs.createWriteStream(filePath));

        // Header
        doc.fontSize(20).text('STUDENT MARKSHEET', 50, 50, { align: 'center' });
        doc.fontSize(12).text(`Academic Year: ${year}-${parseInt(year) + 1} | Semester: ${semester}`, 50, 80, { align: 'center' });

        // Student Details
        doc.fontSize(14).text('Student Details:', 50, 120);
        doc.fontSize(12)
            .text(`Name: ${student.fullName}`, 50, 140)
            .text(`Roll Number: ${student.studentInfo?.rollNumber || 'N/A'}`, 50, 160)
            .text(`Course: ${student.studentInfo?.currentClass?.name || 'N/A'}`, 50, 180)
            .text(`Email: ${student.email}`, 50, 200);

        // Results Table
        doc.fontSize(14).text('Results:', 50, 240);

        const tableTop = 270;
        const tableHeaders = ['Subject', 'Code', 'Credits', 'Theory', 'Practical', 'Total', '%', 'Grade', 'Status'];
        const columnWidths = [80, 60, 50, 60, 60, 60, 40, 40, 50];

        let currentX = 50;

        // Table headers
        doc.fontSize(10);
        tableHeaders.forEach((header, i) => {
            doc.text(header, currentX, tableTop, { width: columnWidths[i], align: 'center' });
            currentX += columnWidths[i];
        });

        // Table content
        let currentY = tableTop + 20;
        results.forEach((result, index) => {
            currentX = 50;
            const theoryMarks = `${result.marks.theory.internal.obtained + result.marks.theory.external.obtained}/${result.marks.theory.internal.total + result.marks.theory.external.total}`;
            const practicalMarks = `${result.marks.practical.internal.obtained + result.marks.practical.external.obtained}/${result.marks.practical.internal.total + result.marks.practical.external.total}`;

            const rowData = [
                result.subject.name.substring(0, 12),
                result.subject.code,
                result.subject.credits.toString(),
                theoryMarks,
                practicalMarks,
                `${result.totalMarks.obtained}/${result.totalMarks.total}`,
                result.percentage.toFixed(1),
                result.grade.letter,
                result.status.toUpperCase()
            ];

            rowData.forEach((data, i) => {
                doc.text(data, currentX, currentY, { width: columnWidths[i], align: 'center' });
                currentX += columnWidths[i];
            });

            currentY += 20;
        });

        // Summary
        const totalCredits = results.reduce((sum, r) => sum + r.subject.credits, 0);
        const earnedCredits = results.filter(r => r.status === 'pass').reduce((sum, r) => sum + r.subject.credits, 0);
        const totalMarks = results.reduce((sum, r) => sum + r.totalMarks.obtained, 0);
        const totalPossible = results.reduce((sum, r) => sum + r.totalMarks.total, 0);
        const overallPercentage = totalPossible > 0 ? (totalMarks / totalPossible) * 100 : 0;

        doc.fontSize(12)
            .text(`Total Credits: ${totalCredits}`, 50, currentY + 40)
            .text(`Earned Credits: ${earnedCredits}`, 200, currentY + 40)
            .text(`Overall Percentage: ${overallPercentage.toFixed(2)}%`, 350, currentY + 40);

        // Footer
        doc.fontSize(10)
            .text('This is a computer-generated document.', 50, doc.page.height - 100)
            .text(`Generated on: ${new Date().toLocaleDateString()}`, 50, doc.page.height - 80);

        doc.end();

        // Send file after creation
        doc.on('end', () => {
            res.download(filePath, fileName, (err) => {
                if (err) {
                    console.error('Download error:', err);
                }
                // Clean up file after download
                fs.unlinkSync(filePath);
            });
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error generating marksheet',
            error: error.message
        });
    }
});

// @route   GET /api/student/analytics
// @desc    Get student performance analytics
// @access  Private (Student)
router.get('/analytics', async (req, res) => {
    try {
        const allResults = await Result.find({
            student: req.user.id,
            isPublished: true
        })
            .populate('subject', 'name code type')
            .sort({ 'academicYear.startYear': 1, semester: 1 });

        if (allResults.length === 0) {
            return res.status(200).json({
                success: true,
                data: {
                    semesterWise: [],
                    subjectWise: [],
                    gradeDistribution: {},
                    trends: []
                }
            });
        }

        // Semester-wise performance
        const semesterWise = {};
        allResults.forEach(result => {
            const key = `${result.academicYear.startYear}-S${result.semester}`;
            if (!semesterWise[key]) {
                semesterWise[key] = {
                    semester: result.semester,
                    academicYear: result.academicYear,
                    totalSubjects: 0,
                    passedSubjects: 0,
                    totalMarks: 0,
                    totalPossible: 0,
                    percentage: 0
                };
            }

            semesterWise[key].totalSubjects++;
            if (result.status === 'pass') {
                semesterWise[key].passedSubjects++;
            }
            semesterWise[key].totalMarks += result.totalMarks.obtained;
            semesterWise[key].totalPossible += result.totalMarks.total;
        });

        // Calculate percentages
        Object.keys(semesterWise).forEach(key => {
            const sem = semesterWise[key];
            sem.percentage = sem.totalPossible > 0 ? (sem.totalMarks / sem.totalPossible) * 100 : 0;
        });

        // Subject-wise performance
        const subjectWise = {};
        allResults.forEach(result => {
            const key = result.subject.code;
            if (!subjectWise[key]) {
                subjectWise[key] = {
                    subject: result.subject,
                    attempts: 0,
                    bestPercentage: 0,
                    latestPercentage: 0,
                    status: 'fail'
                };
            }

            subjectWise[key].attempts++;
            subjectWise[key].latestPercentage = result.percentage;
            if (result.percentage > subjectWise[key].bestPercentage) {
                subjectWise[key].bestPercentage = result.percentage;
            }
            if (result.status === 'pass') {
                subjectWise[key].status = 'pass';
            }
        });

        // Grade distribution
        const gradeDistribution = {};
        allResults.forEach(result => {
            const grade = result.grade.letter;
            gradeDistribution[grade] = (gradeDistribution[grade] || 0) + 1;
        });

        // Performance trends (semester-wise percentage)
        const trends = Object.values(semesterWise).map(sem => ({
            period: `${sem.academicYear.startYear}-S${sem.semester}`,
            percentage: Math.round(sem.percentage * 100) / 100
        }));

        res.status(200).json({
            success: true,
            data: {
                semesterWise: Object.values(semesterWise),
                subjectWise: Object.values(subjectWise),
                gradeDistribution,
                trends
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

// @route   GET /api/student/subjects
// @desc    Get enrolled subjects for current semester
// @access  Private (Student)
router.get('/subjects', async (req, res) => {
    try {
        const student = await User.findById(req.user.id)
            .populate({
                path: 'studentInfo.currentClass',
                populate: {
                    path: 'subjects.subject',
                    select: 'name code credits type description faculty',
                    populate: {
                        path: 'faculty.teacher',
                        select: 'firstName lastName email'
                    }
                }
            });

        if (!student || !student.studentInfo?.currentClass) {
            return res.status(404).json({
                success: false,
                message: 'No course enrollment found'
            });
        }

        const { semester } = req.query;
        let subjects = student.studentInfo.currentClass.subjects;

        // Filter by semester if provided
        if (semester) {
            subjects = subjects.filter(s => s.semester === parseInt(semester));
        }

        res.status(200).json({
            success: true,
            data: {
                course: student.studentInfo.currentClass,
                subjects: subjects.map(s => ({
                    ...s.subject.toObject(),
                    semester: s.semester,
                    isCore: s.isCore
                }))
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

// @route   POST /api/student/feedback
// @desc    Submit feedback/suggestion
// @access  Private (Student)
router.post('/feedback', async (req, res) => {
    try {
        const { subject, message, type = 'general' } = req.body;

        if (!message || message.trim().length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Feedback message is required'
            });
        }

        // Here you would typically save to a Feedback model
        // For now, we'll just log it and return success
        console.log('Feedback received:', {
            student: req.user.id,
            subject,
            message,
            type,
            timestamp: new Date()
        });

        res.status(201).json({
            success: true,
            message: 'Feedback submitted successfully. Thank you for your input!'
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error submitting feedback',
            error: error.message
        });
    }
});

module.exports = router;
