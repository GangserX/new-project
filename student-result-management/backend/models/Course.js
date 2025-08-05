const mongoose = require('mongoose');

const courseSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Course name is required'],
        trim: true,
        maxLength: [100, 'Course name cannot exceed 100 characters']
    },
    code: {
        type: String,
        required: [true, 'Course code is required'],
        unique: true,
        uppercase: true,
        trim: true,
        maxLength: [20, 'Course code cannot exceed 20 characters']
    },
    description: {
        type: String,
        maxLength: [500, 'Description cannot exceed 500 characters']
    },
    duration: {
        years: {
            type: Number,
            required: [true, 'Duration in years is required'],
            min: [1, 'Duration must be at least 1 year'],
            max: [10, 'Duration cannot exceed 10 years']
        },
        semesters: {
            type: Number,
            required: [true, 'Number of semesters is required'],
            min: [1, 'Must have at least 1 semester']
        }
    },
    department: {
        type: String,
        required: [true, 'Department is required'],
        trim: true
    },
    subjects: [{
        subject: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Subject',
            required: true
        },
        semester: {
            type: Number,
            required: true,
            min: 1
        },
        isCore: {
            type: Boolean,
            default: true
        }
    }],
    totalCredits: {
        type: Number,
        default: 0
    },
    maxStudents: {
        type: Number,
        default: 60
    },
    currentEnrollment: {
        type: Number,
        default: 0
    },
    coordinatorId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    academicYear: {
        startYear: {
            type: Number,
            required: true
        },
        endYear: {
            type: Number,
            required: true
        }
    },
    isActive: {
        type: Boolean,
        default: true
    },
    admissionCriteria: {
        minimumPercentage: {
            type: Number,
            min: 0,
            max: 100
        },
        requiredQualification: String,
        entranceExam: String
    },
    fees: {
        tuitionFee: Number,
        labFee: Number,
        examFee: Number,
        totalFee: Number
    }
}, {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// Indexes
courseSchema.index({ code: 1 });
courseSchema.index({ department: 1 });
courseSchema.index({ isActive: 1 });
courseSchema.index({ 'academicYear.startYear': 1 });

// Virtual for enrolled students
courseSchema.virtual('enrolledStudents', {
    ref: 'User',
    localField: '_id',
    foreignField: 'studentInfo.currentClass',
    count: true
});

// Virtual for total semesters
courseSchema.virtual('totalSemesters').get(function () {
    return this.duration.years * 2; // Assuming 2 semesters per year
});

// Pre-save middleware
courseSchema.pre('save', function (next) {
    // Calculate total fee
    if (this.fees) {
        this.fees.totalFee = (this.fees.tuitionFee || 0) +
            (this.fees.labFee || 0) +
            (this.fees.examFee || 0);
    }

    // Update academic end year
    if (this.academicYear && this.academicYear.startYear) {
        this.academicYear.endYear = this.academicYear.startYear + this.duration.years;
    }

    next();
});

// Static methods
courseSchema.statics.findActive = function () {
    return this.find({ isActive: true });
};

courseSchema.statics.findByDepartment = function (department) {
    return this.find({ department, isActive: true });
};

courseSchema.statics.findWithAvailableSeats = function () {
    return this.find({
        isActive: true,
        $expr: { $lt: ['$currentEnrollment', '$maxStudents'] }
    });
};

// Instance methods
courseSchema.methods.addSubject = function (subjectId, semester, isCore = true) {
    this.subjects.push({
        subject: subjectId,
        semester,
        isCore
    });
    return this.save();
};

courseSchema.methods.removeSubject = function (subjectId) {
    this.subjects = this.subjects.filter(
        subject => !subject.subject.equals(subjectId)
    );
    return this.save();
};

module.exports = mongoose.model('Course', courseSchema);
