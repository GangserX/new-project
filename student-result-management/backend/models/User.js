const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
    firstName: {
        type: String,
        required: [true, 'First name is required'],
        trim: true,
        maxLength: [50, 'First name cannot exceed 50 characters']
    },
    lastName: {
        type: String,
        required: [true, 'Last name is required'],
        trim: true,
        maxLength: [50, 'Last name cannot exceed 50 characters']
    },
    email: {
        type: String,
        required: [true, 'Email is required'],
        unique: true,
        lowercase: true,
        match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, 'Please enter a valid email']
    },
    password: {
        type: String,
        required: [true, 'Password is required'],
        minLength: [6, 'Password must be at least 6 characters'],
        select: false
    },
    role: {
        type: String,
        enum: ['admin', 'teacher', 'student'],
        required: [true, 'Role is required']
    },
    phone: {
        type: String,
        match: [/^[\+]?[1-9][\d]{0,15}$/, 'Please enter a valid phone number']
    },
    profileImage: {
        type: String,
        default: null
    },
    isActive: {
        type: Boolean,
        default: true
    },
    lastLogin: {
        type: Date,
        default: null
    },
    passwordResetToken: String,
    passwordResetExpires: Date,
    emailVerificationToken: String,
    isEmailVerified: {
        type: Boolean,
        default: false
    },
    // Additional fields for students
    studentInfo: {
        rollNumber: {
            type: String,
            unique: true,
            sparse: true
        },
        admissionDate: Date,
        dateOfBirth: Date,
        address: {
            street: String,
            city: String,
            state: String,
            zipCode: String,
            country: String
        },
        parentContact: {
            fatherName: String,
            motherName: String,
            guardianPhone: String,
            guardianEmail: String
        },
        currentClass: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Course'
        },
        enrollmentStatus: {
            type: String,
            enum: ['active', 'inactive', 'graduated', 'suspended'],
            default: 'active'
        }
    },
    // Additional fields for teachers
    teacherInfo: {
        employeeId: {
            type: String,
            unique: true,
            sparse: true
        },
        joinDate: Date,
        qualification: String,
        experience: Number,
        specialization: [String],
        assignedSubjects: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Subject'
        }],
        assignedClasses: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Course'
        }],
        salary: {
            type: Number,
            select: false
        }
    }
}, {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// Indexes
userSchema.index({ email: 1 });
userSchema.index({ role: 1 });
userSchema.index({ 'studentInfo.rollNumber': 1 });
userSchema.index({ 'teacherInfo.employeeId': 1 });

// Virtual for full name
userSchema.virtual('fullName').get(function () {
    return `${this.firstName} ${this.lastName}`;
});

// Pre-save middleware to hash password
userSchema.pre('save', async function (next) {
    // Only run this function if password was actually modified
    if (!this.isModified('password')) return next();

    // Hash the password with cost of 12
    this.password = await bcrypt.hash(this.password, 12);
    next();
});

// Instance method to check password
userSchema.methods.correctPassword = async function (candidatePassword, userPassword) {
    return await bcrypt.compare(candidatePassword, userPassword);
};

// Instance method to create password reset token
userSchema.methods.createPasswordResetToken = function () {
    const resetToken = require('crypto').randomBytes(32).toString('hex');

    this.passwordResetToken = require('crypto')
        .createHash('sha256')
        .update(resetToken)
        .digest('hex');

    // Set expiry to 10 minutes
    this.passwordResetExpires = Date.now() + 10 * 60 * 1000;

    return resetToken;
};

// Static method to find active users
userSchema.statics.findActive = function () {
    return this.find({ isActive: true });
};

// Static method to find by role
userSchema.statics.findByRole = function (role) {
    return this.find({ role, isActive: true });
};

module.exports = mongoose.model('User', userSchema);
