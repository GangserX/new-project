const mongoose = require('mongoose');

const resultSchema = new mongoose.Schema({
    student: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: [true, 'Student is required']
    },
    subject: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Subject',
        required: [true, 'Subject is required']
    },
    course: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Course',
        required: [true, 'Course is required']
    },
    academicYear: {
        startYear: {
            type: Number,
            required: [true, 'Academic start year is required']
        },
        endYear: {
            type: Number,
            required: [true, 'Academic end year is required']
        }
    },
    semester: {
        type: Number,
        required: [true, 'Semester is required'],
        min: [1, 'Semester must be at least 1'],
        max: [12, 'Semester cannot exceed 12']
    },
    term: {
        type: String,
        enum: ['mid-term', 'final', 'supplementary'],
        required: [true, 'Term is required'],
        default: 'final'
    },
    marks: {
        theory: {
            internal: {
                obtained: {
                    type: Number,
                    min: 0,
                    default: 0
                },
                total: {
                    type: Number,
                    min: 0,
                    default: 0
                },
                components: [{
                    name: String,
                    obtained: Number,
                    total: Number,
                    date: Date
                }]
            },
            external: {
                obtained: {
                    type: Number,
                    min: 0,
                    default: 0
                },
                total: {
                    type: Number,
                    min: 0,
                    default: 100
                },
                examDate: Date
            }
        },
        practical: {
            internal: {
                obtained: {
                    type: Number,
                    min: 0,
                    default: 0
                },
                total: {
                    type: Number,
                    min: 0,
                    default: 0
                }
            },
            external: {
                obtained: {
                    type: Number,
                    min: 0,
                    default: 0
                },
                total: {
                    type: Number,
                    min: 0,
                    default: 0
                },
                examDate: Date
            }
        }
    },
    totalMarks: {
        obtained: {
            type: Number,
            default: 0
        },
        total: {
            type: Number,
            default: 100
        }
    },
    percentage: {
        type: Number,
        min: 0,
        max: 100,
        default: 0
    },
    grade: {
        letter: {
            type: String,
            default: 'F'
        },
        points: {
            type: Number,
            min: 0,
            max: 10,
            default: 0
        }
    },
    status: {
        type: String,
        enum: ['pass', 'fail', 'absent', 'detained', 'promoted'],
        default: 'fail'
    },
    attendance: {
        classesAttended: {
            type: Number,
            min: 0,
            default: 0
        },
        totalClasses: {
            type: Number,
            min: 0,
            default: 0
        },
        percentage: {
            type: Number,
            min: 0,
            max: 100,
            default: 0
        }
    },
    remarks: {
        type: String,
        maxLength: [500, 'Remarks cannot exceed 500 characters']
    },
    enteredBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: [true, 'Entered by teacher is required']
    },
    entryDate: {
        type: Date,
        default: Date.now
    },
    lastModified: {
        type: Date,
        default: Date.now
    },
    modifiedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    isPublished: {
        type: Boolean,
        default: false
    },
    publishedDate: Date,
    isLocked: {
        type: Boolean,
        default: false
    }
}, {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// Compound indexes for efficient queries
resultSchema.index({ student: 1, subject: 1, semester: 1, academicYear: 1 }, { unique: true });
resultSchema.index({ student: 1, semester: 1, academicYear: 1 });
resultSchema.index({ subject: 1, semester: 1, academicYear: 1 });
resultSchema.index({ course: 1, semester: 1, academicYear: 1 });
resultSchema.index({ enteredBy: 1 });
resultSchema.index({ isPublished: 1 });

// Virtual for pass/fail based on subject passing criteria
resultSchema.virtual('isPassed').get(function () {
    // Get subject passing criteria (you might need to populate subject)
    const passingPercentage = 40; // Default passing percentage
    return this.percentage >= passingPercentage;
});

// Pre-save middleware to calculate totals and grades
resultSchema.pre('save', function (next) {
    // Calculate theory total
    const theoryInternal = this.marks.theory.internal.obtained || 0;
    const theoryExternal = this.marks.theory.external.obtained || 0;
    const theoryTotal = theoryInternal + theoryExternal;

    // Calculate practical total
    const practicalInternal = this.marks.practical.internal.obtained || 0;
    const practicalExternal = this.marks.practical.external.obtained || 0;
    const practicalTotal = practicalInternal + practicalExternal;

    // Calculate overall totals
    this.totalMarks.obtained = theoryTotal + practicalTotal;

    // Calculate total possible marks
    this.totalMarks.total = (this.marks.theory.internal.total || 0) +
        (this.marks.theory.external.total || 0) +
        (this.marks.practical.internal.total || 0) +
        (this.marks.practical.external.total || 0);

    // Calculate percentage
    if (this.totalMarks.total > 0) {
        this.percentage = Math.round((this.totalMarks.obtained / this.totalMarks.total) * 100 * 100) / 100;
    }

    // Calculate attendance percentage
    if (this.attendance.totalClasses > 0) {
        this.attendance.percentage = Math.round(
            (this.attendance.classesAttended / this.attendance.totalClasses) * 100 * 100
        ) / 100;
    }

    // Determine grade based on percentage
    this.grade = this.calculateGrade(this.percentage);

    // Determine status
    this.status = this.determineStatus();

    // Update last modified
    this.lastModified = new Date();

    next();
});

// Instance methods
resultSchema.methods.calculateGrade = function (percentage) {
    // Default grading scale
    const gradingScale = [
        { grade: 'A+', minPercentage: 90, maxPercentage: 100, points: 10 },
        { grade: 'A', minPercentage: 80, maxPercentage: 89, points: 9 },
        { grade: 'B+', minPercentage: 70, maxPercentage: 79, points: 8 },
        { grade: 'B', minPercentage: 60, maxPercentage: 69, points: 7 },
        { grade: 'C+', minPercentage: 50, maxPercentage: 59, points: 6 },
        { grade: 'C', minPercentage: 40, maxPercentage: 49, points: 5 },
        { grade: 'F', minPercentage: 0, maxPercentage: 39, points: 0 }
    ];

    const grade = gradingScale.find(g =>
        percentage >= g.minPercentage && percentage <= g.maxPercentage
    );

    return {
        letter: grade ? grade.grade : 'F',
        points: grade ? grade.points : 0
    };
};

resultSchema.methods.determineStatus = function () {
    if (this.attendance.percentage < 75) {
        return 'detained';
    }
    if (this.percentage >= 40) {
        return 'pass';
    }
    return 'fail';
};

resultSchema.methods.publish = function () {
    this.isPublished = true;
    this.publishedDate = new Date();
    return this.save();
};

resultSchema.methods.lock = function () {
    this.isLocked = true;
    return this.save();
};

// Static methods
resultSchema.statics.findByStudent = function (studentId, academicYear = null, semester = null) {
    const query = { student: studentId };
    if (academicYear) query.academicYear = academicYear;
    if (semester) query.semester = semester;
    return this.find(query).populate('subject course');
};

resultSchema.statics.findBySubject = function (subjectId, academicYear = null, semester = null) {
    const query = { subject: subjectId };
    if (academicYear) query.academicYear = academicYear;
    if (semester) query.semester = semester;
    return this.find(query).populate('student');
};

resultSchema.statics.findByCourse = function (courseId, academicYear = null, semester = null) {
    const query = { course: courseId };
    if (academicYear) query.academicYear = academicYear;
    if (semester) query.semester = semester;
    return this.find(query).populate('student subject');
};

resultSchema.statics.getClassAnalytics = function (courseId, subjectId, semester, academicYear) {
    return this.aggregate([
        {
            $match: {
                course: mongoose.Types.ObjectId(courseId),
                subject: mongoose.Types.ObjectId(subjectId),
                semester: semester,
                'academicYear.startYear': academicYear
            }
        },
        {
            $group: {
                _id: null,
                averagePercentage: { $avg: '$percentage' },
                highestPercentage: { $max: '$percentage' },
                lowestPercentage: { $min: '$percentage' },
                totalStudents: { $sum: 1 },
                passedStudents: {
                    $sum: {
                        $cond: [{ $gte: ['$percentage', 40] }, 1, 0]
                    }
                },
                failedStudents: {
                    $sum: {
                        $cond: [{ $lt: ['$percentage', 40] }, 1, 0]
                    }
                }
            }
        },
        {
            $addFields: {
                passPercentage: {
                    $multiply: [
                        { $divide: ['$passedStudents', '$totalStudents'] },
                        100
                    ]
                }
            }
        }
    ]);
};

module.exports = mongoose.model('Result', resultSchema);
