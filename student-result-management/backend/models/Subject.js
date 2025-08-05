const mongoose = require('mongoose');

const subjectSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Subject name is required'],
        trim: true,
        maxLength: [100, 'Subject name cannot exceed 100 characters']
    },
    code: {
        type: String,
        required: [true, 'Subject code is required'],
        unique: true,
        uppercase: true,
        trim: true,
        maxLength: [20, 'Subject code cannot exceed 20 characters']
    },
    description: {
        type: String,
        maxLength: [1000, 'Description cannot exceed 1000 characters']
    },
    credits: {
        type: Number,
        required: [true, 'Credits are required'],
        min: [1, 'Credits must be at least 1'],
        max: [10, 'Credits cannot exceed 10']
    },
    type: {
        type: String,
        enum: ['theory', 'practical', 'theory-practical'],
        required: [true, 'Subject type is required'],
        default: 'theory'
    },
    department: {
        type: String,
        required: [true, 'Department is required'],
        trim: true
    },
    syllabus: {
        topics: [String],
        learningOutcomes: [String],
        prerequisites: [String],
        textbooks: [{
            title: String,
            author: String,
            isbn: String,
            edition: String
        }],
        referenceBooks: [{
            title: String,
            author: String,
            isbn: String
        }]
    },
    assessment: {
        theory: {
            internal: {
                percentage: {
                    type: Number,
                    min: 0,
                    max: 100,
                    default: 30
                },
                components: [{
                    name: String,
                    maxMarks: Number,
                    weightage: Number
                }]
            },
            external: {
                percentage: {
                    type: Number,
                    min: 0,
                    max: 100,
                    default: 70
                },
                maxMarks: {
                    type: Number,
                    default: 100
                },
                passingMarks: {
                    type: Number,
                    default: 40
                }
            }
        },
        practical: {
            internal: {
                percentage: {
                    type: Number,
                    min: 0,
                    max: 100,
                    default: 50
                },
                maxMarks: {
                    type: Number,
                    default: 50
                }
            },
            external: {
                percentage: {
                    type: Number,
                    min: 0,
                    max: 100,
                    default: 50
                },
                maxMarks: {
                    type: Number,
                    default: 50
                }
            }
        }
    },
    grading: {
        scale: {
            type: String,
            enum: ['10-point', 'letter', 'percentage'],
            default: 'percentage'
        },
        grades: [{
            grade: String,
            minPercentage: Number,
            maxPercentage: Number,
            gradePoints: Number
        }]
    },
    faculty: [{
        teacher: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        },
        role: {
            type: String,
            enum: ['coordinator', 'lecturer', 'lab-instructor'],
            default: 'lecturer'
        }
    }],
    schedule: {
        lecturesPerWeek: {
            type: Number,
            min: 1,
            max: 10,
            default: 3
        },
        labHoursPerWeek: {
            type: Number,
            min: 0,
            max: 10,
            default: 0
        },
        totalHours: Number
    },
    isActive: {
        type: Boolean,
        default: true
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    }
}, {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// Indexes
subjectSchema.index({ code: 1 });
subjectSchema.index({ department: 1 });
subjectSchema.index({ type: 1 });
subjectSchema.index({ isActive: 1 });

// Virtual for total marks
subjectSchema.virtual('totalMarks').get(function () {
    let total = 0;
    if (this.type === 'theory' || this.type === 'theory-practical') {
        total += this.assessment.theory.external.maxMarks || 0;
    }
    if (this.type === 'practical' || this.type === 'theory-practical') {
        total += (this.assessment.practical.internal.maxMarks || 0) +
            (this.assessment.practical.external.maxMarks || 0);
    }
    return total;
});

// Pre-save middleware
subjectSchema.pre('save', function (next) {
    // Calculate total hours
    if (this.schedule) {
        this.schedule.totalHours = (this.schedule.lecturesPerWeek || 0) +
            (this.schedule.labHoursPerWeek || 0);
    }

    // Set default grading scale if not provided
    if (!this.grading.grades || this.grading.grades.length === 0) {
        this.grading.grades = [
            { grade: 'A+', minPercentage: 90, maxPercentage: 100, gradePoints: 10 },
            { grade: 'A', minPercentage: 80, maxPercentage: 89, gradePoints: 9 },
            { grade: 'B+', minPercentage: 70, maxPercentage: 79, gradePoints: 8 },
            { grade: 'B', minPercentage: 60, maxPercentage: 69, gradePoints: 7 },
            { grade: 'C+', minPercentage: 50, maxPercentage: 59, gradePoints: 6 },
            { grade: 'C', minPercentage: 40, maxPercentage: 49, gradePoints: 5 },
            { grade: 'F', minPercentage: 0, maxPercentage: 39, gradePoints: 0 }
        ];
    }

    next();
});

// Static methods
subjectSchema.statics.findActive = function () {
    return this.find({ isActive: true });
};

subjectSchema.statics.findByDepartment = function (department) {
    return this.find({ department, isActive: true });
};

subjectSchema.statics.findByType = function (type) {
    return this.find({ type, isActive: true });
};

subjectSchema.statics.findByTeacher = function (teacherId) {
    return this.find({
        'faculty.teacher': teacherId,
        isActive: true
    });
};

// Instance methods
subjectSchema.methods.addFaculty = function (teacherId, role = 'lecturer') {
    // Check if teacher already exists
    const existingFaculty = this.faculty.find(f => f.teacher.equals(teacherId));
    if (!existingFaculty) {
        this.faculty.push({ teacher: teacherId, role });
        return this.save();
    }
    return this;
};

subjectSchema.methods.removeFaculty = function (teacherId) {
    this.faculty = this.faculty.filter(f => !f.teacher.equals(teacherId));
    return this.save();
};

subjectSchema.methods.getGrade = function (percentage) {
    const grade = this.grading.grades.find(g =>
        percentage >= g.minPercentage && percentage <= g.maxPercentage
    );
    return grade || { grade: 'F', gradePoints: 0 };
};

module.exports = mongoose.model('Subject', subjectSchema);
